'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button } from '@filmary/ui';
import type { BookMergePreview } from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n, type MessageKey } from '../../i18n';
import { bookHref } from '../../lib/links';
import { useSession } from '../shell/providers';
import { useConfirm } from '../shared/feedback/confirm';

export function BookDuplicateMergeForm() {
  const { t, error } = useI18n();
  const { session } = useSession();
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
    <details className="panel">
      <summary>{t('source.mergeTitle')}</summary>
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
