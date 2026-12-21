'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type { DataSummary } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useActions } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';

interface Action {
  /** Path below /me/data. */
  path: string;
  label: MessageKey;
  count: (summary: DataSummary) => number;
  /** Content deletions ask to type a confirmation word. */
  typed?: boolean;
}
const groups: { title: MessageKey; text: MessageKey; actions: Action[] }[] = [
  {
    title: 'danger.scoresTitle',
    text: 'danger.scoresText',
    actions: [
      { path: 'scores/MOVIE', label: 'danger.scoresMovies', count: (s) => s.rated.MOVIE },
      { path: 'scores/TV', label: 'danger.scoresShows', count: (s) => s.rated.TV },
    ],
  },
  {
    title: 'danger.favoritesTitle',
    text: 'danger.favoritesText',
    actions: [{ path: 'favorites', label: 'danger.favoritesButton', count: (s) => s.favorites }],
  },
  {
    title: 'danger.reviewsTitle',
    text: 'danger.reviewsText',
    actions: [
      { path: 'reviews', label: 'danger.reviewsButton', count: (s) => s.reviews, typed: true },
    ],
  },
  {
    title: 'danger.messagesTitle',
    text: 'danger.messagesText',
    actions: [
      { path: 'community', label: 'danger.messagesButton', count: (s) => s.messages, typed: true },
    ],
  },
  {
    title: 'danger.listTitle',
    text: 'danger.listText',
    actions: [
      {
        path: 'list/MOVIE',
        label: 'danger.listMovies',
        count: (s) => s.entries.MOVIE,
        typed: true,
      },
      { path: 'list/TV', label: 'danger.listShows', count: (s) => s.entries.TV, typed: true },
    ],
  },
];

/** Settings → data: irreversible bulk actions on the own account (AniList-style). */
export function DataResetSection() {
  const { t, tp, error: describe } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const summary = useQuery({
    queryKey: ['data-summary', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<DataSummary>('/me/data/summary'),
  });
  const [pending, setPending] = useState<Action | null>(null);
  const [typed, setTyped] = useState('');
  const [running, setRunning] = useState(false);
  const word = t('danger.word');
  const open = (action: Action) => {
    setTyped('');
    setPending(action);
  };
  async function run() {
    if (!pending) return;
    setRunning(true);
    try {
      const result = await actions.resetData(pending.path);
      toast(tp('danger.done', result.count));
      setPending(null);
    } catch (failure) {
      toast(describe(failure), 'error');
    } finally {
      setRunning(false);
    }
  }
  const affected = pending && summary.data ? pending.count(summary.data) : 0;
  return (
    <section className="panel settings-section data-danger" aria-labelledby="data-danger-title">
      <div className="settings-intro">
        <h2 id="data-danger-title">{t('danger.title')}</h2>
        <p>{t('danger.intro')}</p>
      </div>
      <div className="danger-list">
        {groups.map((group) => (
          <div key={group.title} className="danger-item">
            <h3>{t(group.title)}</h3>
            <p>{t(group.text)}</p>
            <div className="settings-actions">
              {group.actions.map((action) => {
                const count = summary.data ? action.count(summary.data) : null;
                return (
                  <Button
                    key={action.path}
                    variant="danger"
                    size="sm"
                    disabled={!count}
                    onClick={() => open(action)}
                  >
                    {t(action.label)}
                    {count !== null && <span className="danger-count">{count}</span>}
                  </Button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <Dialog
        open={!!pending}
        onOpenChange={(value) => !value && !running && setPending(null)}
        title={pending ? t(pending.label) + '?' : ''}
        description={t('danger.confirmText')}
        size="sm"
        dismissible={!running}
      >
        <form
          className="danger-confirm"
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <p className="muted">{tp('danger.affected', affected)}</p>
          {pending?.typed && (
            <label className="field">
              <span className="field-label">{t('danger.typeHint', { word })}</span>
              <input
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            </label>
          )}
          <div className="button-row end">
            <Button variant="ghost" onClick={() => setPending(null)} disabled={running}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={running || (!!pending?.typed && typed.trim().toUpperCase() !== word)}
            >
              {running ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
              {pending ? t(pending.label) : ''}
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
