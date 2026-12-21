'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { GitMerge, History, Loader2, RotateCcw, Undo2 } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type { BookHistory, BookHistoryItem } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useBookModeration } from '../../../lib/books';
import { useI18n, type MessageKey } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { EmptyState, ErrorState } from '../../shared/feedback/states';
import { useToast } from '../../shared/feedback/toast';

/** Label of a changed field: book fields and author fields share the "books.field" keys. */
function fieldLabel(field: string, t: (key: MessageKey) => string) {
  if (field === 'created') return t('books.history.created');
  return t(('books.field.' + field) as MessageKey);
}
function RestoreDialog({ item, onClose }: { item: BookHistoryItem; onClose: () => void }) {
  const { t, error } = useI18n();
  const decide = useBookModeration();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t('books.history.restoreTitle')}
      size="sm"
      closeLabel={t('common.close')}
    >
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void decide('/contributions/' + item.id + '/restore', { reason: reason.trim() })
            .then(() => {
              toast(t('books.history.restoreRequested'));
              onClose();
            })
            .catch((failure: unknown) => toast(error(failure), 'error'))
            .finally(() => setBusy(false));
        }}
      >
        <p className="muted">{t('books.history.restoreText')}</p>
        <div className="field">
          <label htmlFor="restore-reason">{t('books.history.restoreReason')}</label>
          <textarea
            id="restore-reason"
            rows={3}
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <p className="field-hint">{t('books.edit.reviewRule')}</p>
        <div className="button-row end">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || reason.trim().length < 5}>
            {busy ? <Loader2 size={15} className="spin" /> : <Undo2 size={15} />}
            {t('books.history.restore')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
/**
 * Published community changes with who proposed them, the reasons of moderation and the
 * publishing reason. Moderators may ask to restore the latest change (one version back).
 */
export function ChangeHistory({ path }: { path: string }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const moderator = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const [restoring, setRestoring] = useState<BookHistoryItem | null>(null);
  const query = useQuery({
    queryKey: ['book-history', path],
    queryFn: () => api<BookHistory>(path),
  });
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  if (!query.data.items.length)
    return (
      <EmptyState icon={History} title={t('books.history.empty')} compact>
        <p>{t('books.history.emptyText')}</p>
      </EmptyState>
    );
  return (
    <section className="change-history" aria-label={t('books.history.title')}>
      <ol className="review-timeline">
        {query.data.items.map((item) => (
          <li
            key={item.id}
            className={'review-event history-entry' + (item.revertedAt ? ' is-reverted' : '')}
          >
            <span className="review-event-icon" aria-hidden="true">
              {item.kind === 'RESTORE' ? <RotateCcw size={14} /> : <GitMerge size={14} />}
            </span>
            <div className="review-event-body">
              <p className="history-head">
                <strong>{t(('books.contrib.kind.' + item.kind) as MessageKey)}</strong>
                <time className="muted" dateTime={item.publishedAt}>
                  {f.dateTime(item.publishedAt)}
                </time>
                {item.author && (
                  <span className="muted">
                    {t('books.history.by')}{' '}
                    <Link href={'/u/' + item.author.username}>{item.author.displayName}</Link>
                  </span>
                )}
                {item.revertedAt && (
                  <span className="chip history-reverted">
                    {t('books.history.reverted', { date: f.date(item.revertedAt) ?? '' })}
                  </span>
                )}
              </p>
              {(item.fields.length > 0 || item.editions > 0 || item.newEditions > 0) && (
                <ul className="history-fields">
                  {item.fields.map((field) => (
                    <li key={field} className="chip">
                      {fieldLabel(field, t)}
                    </li>
                  ))}
                  {item.editions > 0 && (
                    <li className="chip">
                      {t('books.history.editions', { count: item.editions })}
                    </li>
                  )}
                  {item.newEditions > 0 && (
                    <li className="chip">
                      {t('books.history.newEditions', { count: item.newEditions })}
                    </li>
                  )}
                </ul>
              )}
              {item.reason && (
                <blockquote>
                  <span className="history-label">{t('books.pr.reasonLabel')}</span>
                  {item.reason}
                </blockquote>
              )}
              {item.reviews.map((review, index) => (
                <blockquote key={index} className="history-review">
                  <span className="history-label">
                    {t(review.role === 'ADMIN' ? 'books.pr.roleAdmin' : 'books.pr.roleModerator')}{' '}
                    {t(('books.pr.verdict.' + review.verdict) as MessageKey)}
                  </span>
                  {review.comment}
                </blockquote>
              ))}
              {item.publishReason && (
                <blockquote className="history-review">
                  <span className="history-label">{t('books.history.publishReason')}</span>
                  {item.publishReason}
                </blockquote>
              )}
              <div className="button-row history-actions">
                {/* The full review page is for moderation and the proposing person. */}
                {(moderator || item.author?.username === session.user?.username) && (
                  <Link href={'/books/proposals/' + item.id} className="text-link small">
                    {t('books.history.details')}
                  </Link>
                )}
                {moderator && item.restoreId && (
                  <Link href={'/books/proposals/' + item.restoreId} className="text-link small">
                    {t('books.history.restoreOpen')}
                  </Link>
                )}
                {moderator && item.restorable && !item.restoreId && (
                  <Button variant="ghost" size="sm" onClick={() => setRestoring(item)}>
                    <Undo2 size={14} /> {t('books.history.restore')}
                  </Button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {restoring && (
        <RestoreDialog
          item={restoring}
          onClose={() => {
            setRestoring(null);
            void query.refetch();
          }}
        />
      )}
    </section>
  );
}
