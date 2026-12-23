'use client';
import { useState } from 'react';
import { BookMarked, Eye, ListPlus, Trash2, X } from 'lucide-react';
import { Button, Dialog, MenuItem } from '@taleshelf/ui';
import type { BookListSummary, BookShelfBulkAction } from '@taleshelf/contracts';
import { readingOrder, useBookActions } from '../../lib/books';
import { todayIso } from '../../lib/format';
import { useI18n } from '../../i18n';
import { BulkMenu } from '../library/library-bulk';
import { useToast } from '../shared/feedback/toast';
import { useReadingLabel } from './books';

/** Sticky action bar for the selected books of the own shelf, like the one for films. */
export function BookBulkBar({
  selected,
  lists,
  onClear,
  onClose,
}: {
  selected: string[];
  lists: BookListSummary[];
  onClear: () => void;
  /** Leaves the selection mode. */
  onClose: () => void;
}) {
  const { t, tp, error } = useI18n();
  const label = useReadingLabel();
  const actions = useBookActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const run = async (action: BookShelfBulkAction) => {
    setBusy(true);
    try {
      const result = await actions.bulkEdit(selected, action);
      toast(
        tp('bulk.booksResult', result.updated) +
          (result.skipped ? ' · ' + tp('bulk.booksUnchanged', result.skipped) : ''),
      );
      setConfirm(false);
      onClear();
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const none = selected.length === 0 || busy;
  return (
    <div className="bulk-bar" role="toolbar" aria-label={tp('bulk.count', selected.length)}>
      <span className="bulk-count" aria-live="polite">
        {tp('bulk.count', selected.length)}
      </span>
      <div className="bulk-actions">
        <BulkMenu icon={BookMarked} label={t('bulk.status')} disabled={none}>
          {readingOrder.map((value) => (
            <MenuItem
              key={value}
              onSelect={() => void run({ kind: 'status', status: value, date: todayIso() })}
            >
              {label(value)}
            </MenuItem>
          ))}
        </BulkMenu>
        <BulkMenu icon={Eye} label={t('bulk.visibility')} disabled={none}>
          {(
            [
              ['PUBLIC', 'privacy.public'],
              ['FOLLOWERS', 'privacy.friends'],
              ['PRIVATE', 'privacy.private'],
            ] as const
          ).map(([value, key]) => (
            <MenuItem
              key={value}
              onSelect={() => void run({ kind: 'visibility', visibility: value })}
            >
              {t(key)}
            </MenuItem>
          ))}
        </BulkMenu>
        <BulkMenu icon={ListPlus} label={t('bulk.list')} disabled={none}>
          {lists.length ? (
            lists.map((list) => (
              <MenuItem key={list.id} onSelect={() => void run({ kind: 'list', listId: list.id })}>
                {list.name}
              </MenuItem>
            ))
          ) : (
            <MenuItem disabled>{t('bulk.noLists')}</MenuItem>
          )}
        </BulkMenu>
        <button
          type="button"
          className="bulk-button is-danger"
          disabled={none}
          onClick={() => setConfirm(true)}
        >
          <Trash2 size={15} aria-hidden="true" />
          <span>{t('bulk.remove')}</span>
        </button>
      </div>
      <button
        type="button"
        className="icon-button small bulk-close"
        aria-label={t('bulk.close')}
        title={t('bulk.close')}
        onClick={onClose}
      >
        <X size={16} />
      </button>
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={tp('bulk.booksRemoveTitle', selected.length)}
        dismissible={!busy}
        closeLabel={t('common.close')}
      >
        <p>{t('bulk.booksRemoveText')}</p>
        <div className="button-row end">
          <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void run({ kind: 'remove' })}>
            <Trash2 size={15} /> {t('bulk.remove')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
