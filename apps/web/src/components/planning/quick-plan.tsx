'use client';
import { Bookmark, BookmarkPlus, Check, Loader2 } from 'lucide-react';
import type { MediaCard } from '@taleshelf/contracts';
import { useActions, useLibraryIndex } from '../../lib/hooks';
import { useMediaPending } from '../../lib/pending';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { StatusMenu } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';

/**
 * Poster overlay in the calendar: one click puts a title on the own plan. Titles already in
 * the library show a small marker instead (a check once completed), which opens the status menu.
 */
export function QuickPlan({ media }: { media: MediaCard }) {
  const { session } = useSession();
  const { t, status, error } = useI18n();
  const { map, ready } = useLibraryIndex();
  const actions = useActions();
  const toast = useToast();
  const pending = useMediaPending(media.id);
  if (!session.user || !ready) return null;
  const entry = map.get(media.id);
  if (!entry?.status)
    return (
      <button
        type="button"
        className="quick-plan"
        aria-label={t('quickPlan.add', { title: media.title })}
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() =>
          void actions
            .patch(media.id, { status: 'PLANNING' })
            .then(() => toast(t('toast.planned', { title: media.title })))
            .catch((failure: unknown) => toast(error(failure), 'error'))
        }
      >
        {pending ? (
          <Loader2 size={15} className="spin" aria-hidden="true" />
        ) : (
          <BookmarkPlus size={15} aria-hidden="true" />
        )}
        <span>{t('quickPlan.label')}</span>
      </button>
    );
  const seen = entry.status === 'COMPLETED';
  const label = seen
    ? t('quickPlan.seen', { title: media.title })
    : t('quickPlan.inLibrary', { title: media.title, status: status(entry.status, media.type) });
  return (
    <StatusMenu
      media={media}
      entry={entry}
      trigger={
        <button
          type="button"
          className={'quick-plan-mark' + (seen ? ' is-seen' : '')}
          aria-label={label}
          title={label}
          aria-busy={pending || undefined}
        >
          {pending ? (
            <Loader2 size={14} className="spin" aria-hidden="true" />
          ) : seen ? (
            <Check size={14} strokeWidth={2.8} aria-hidden="true" />
          ) : (
            <Bookmark size={14} fill="currentColor" aria-hidden="true" />
          )}
        </button>
      }
    />
  );
}
