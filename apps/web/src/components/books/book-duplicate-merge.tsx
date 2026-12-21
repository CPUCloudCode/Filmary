'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button } from '@taleshelf/ui';
import type { BookDuplicateCandidate, BookMergePreview } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useI18n, type MessageKey } from '../../i18n';
import { bookHref } from '../../lib/links';
import { useSession } from '../shell/providers';
import { useConfirm } from '../shared/feedback/confirm';
import { useToast } from '../shared/feedback/toast';

export function BookDuplicateMergeForm() {
  const { t, tp, error } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const cache = useQueryClient();
  const confirm = useConfirm();
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<BookMergePreview>();
  const [merged, setMerged] = useState<string>();
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const path = '/moderation/books/duplicates';
  const candidates = useQuery({
    queryKey: ['book-duplicate-candidates'],
    enabled: open,
    queryFn: () => api<{ items: BookDuplicateCandidate[] }>(path + '/candidates'),
  });
  async function scan() {
    setBusy(true);
    try {
      const { merged } = await api<{ merged: number }>(
        path + '/scan',
        { method: 'POST' },
        session.csrfToken,
      );
      toast(tp('source.dedupeMerged', merged));
      await cache.invalidateQueries();
    } catch (problem) {
      toast(error(problem), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function check(item: BookDuplicateCandidate) {
    setBusy(true);
    setFailure('');
    setMerged(undefined);
    setSource(item.source.id);
    setTarget(item.target.id);
    try {
      setPreview(
        await api<BookMergePreview>(
          path + '?' + new URLSearchParams({ sourceId: item.source.id, targetId: item.target.id }),
        ),
      );
    } catch (problem) {
      setFailure(error(problem));
    } finally {
      setBusy(false);
    }
  }
  const describe = (work: BookDuplicateCandidate['source']) =>
    [work.authors.join(', '), work.year].filter(Boolean).join(' · ');
  async function resolve(value: string) {
    const ref =
      value
        .trim()
        .replace(/[?#].*$/, '')
        .replace(/\/$/, '')
        .split('/')
        .at(-1) ?? '';
    return (await api<{ id: string }>('/refs/books/' + encodeURIComponent(ref))).id;
  }
  async function run(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    try {
      if (!preview) {
        const [sourceId, targetId] = await Promise.all([resolve(source), resolve(target)]);
        setMerged(undefined);
        setPreview(
          await api<BookMergePreview>(path + '?' + new URLSearchParams({ sourceId, targetId })),
        );
        return;
      }
      if (
        preview.conflicts.length ||
        !(await confirm({
          message: t('source.mergeConfirm', {
            source: preview.source.title,
            target: preview.target.title,
          }),
          action: t('source.mergeApply'),
        }))
      )
        return;
      const { id } = await api<{ id: string }>(
        path,
        {
          method: 'POST',
          body: JSON.stringify({
            sourceId: preview.source.id,
            targetId: preview.target.id,
            sourceRevision: preview.source.revision,
            targetRevision: preview.target.revision,
            reason,
          }),
        },
        session.csrfToken,
      );
      setMerged(id);
      setPreview(undefined);
      setSource('');
      setTarget('');
      setReason('');
      await cache.invalidateQueries();
    } catch (problem) {
      setFailure(error(problem));
      setPreview(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('source.mergeTitle')}</summary>
      <section className="book-dedupe" aria-labelledby="book-dedupe-title">
        <div className="book-dedupe-head">
          <h3 id="book-dedupe-title">{t('source.dedupeTitle')}</h3>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void scan()}>
            {t('source.dedupeScan')}
          </Button>
        </div>
        <p className="field-hint">{t('source.dedupeHint')}</p>
        {candidates.data && !candidates.data.items.length && (
          <p className="muted small">{t('source.dedupeNone')}</p>
        )}
        {!!candidates.data?.items.length && (
          <ul>
            {candidates.data.items.map((item) => (
              <li key={item.source.id + item.target.id}>
                <p>
                  <Link href={bookHref(item.source)}>{item.source.title}</Link>{' '}
                  <small className="muted">{describe(item.source)}</small> →{' '}
                  <Link href={bookHref(item.target)}>{item.target.title}</Link>{' '}
                  <small className="muted">{describe(item.target)}</small>
                </p>
                <p className="muted small">
                  {item.conflicts.length ? item.conflicts.join(' ') : t('source.dedupeNext')}
                </p>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void check(item)}>
                  {t('source.mergePreview')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <form className="field" onSubmit={(event) => void run(event)}>
        <label htmlFor="book-merge-source">{t('source.mergeSource')}</label>
        <input
          id="book-merge-source"
          value={source}
          disabled={busy}
          required
          onChange={(event) => {
            setSource(event.target.value);
            setPreview(undefined);
          }}
        />
        <label htmlFor="book-merge-target">{t('source.mergeTarget')}</label>
        <input
          id="book-merge-target"
          value={target}
          disabled={busy}
          required
          onChange={(event) => {
            setTarget(event.target.value);
            setPreview(undefined);
          }}
        />
        {preview && (
          <>
            <p>
              <Link href={bookHref(preview.source)}>{preview.source.title}</Link> →{' '}
              <Link href={bookHref(preview.target)}>{preview.target.title}</Link>
            </p>
            <p>
              {t('source.mergeCounts', {
                editions: preview.editions,
                readings: preview.readings,
                reviews: preview.reviews,
                lists: preview.lists,
              })}
            </p>
            {preview.replaced.length > 0 && (
              <p className="muted">
                {t('source.mergeReplaced', {
                  fields: preview.replaced
                    .map((field) => t(('books.field.' + field) as MessageKey))
                    .join(', '),
                })}
              </p>
            )}
            {preview.conflicts.map((item) => (
              <p role="status" key={item}>
                {item}
              </p>
            ))}
            <label htmlFor="book-merge-reason">{t('source.reason')}</label>
            <input
              id="book-merge-reason"
              value={reason}
              maxLength={1000}
              minLength={5}
              required
              onChange={(event) => setReason(event.target.value)}
            />
          </>
        )}
        {failure && <p role="alert">{failure}</p>}
        {merged && (
          <p role="status">
            <Link href={bookHref({ id: merged })}>{t('source.mergeDone')}</Link>
          </p>
        )}
        <Button
          type="submit"
          disabled={busy || (preview && (preview.conflicts.length > 0 || reason.trim().length < 5))}
        >
          {t(preview ? 'source.mergeApply' : 'source.mergePreview')}
        </Button>
      </form>
    </details>
  );
}
