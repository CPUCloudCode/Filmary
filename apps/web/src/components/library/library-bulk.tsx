'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  AlarmClock,
  ChevronDown,
  Eye,
  Flag,
  Hash,
  ListPlus,
  Plus,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  Button,
  Dialog,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from '@taleshelf/ui';
import {
  planPriorities,
  type CustomListSummary,
  type LibraryBulkAction,
  type LibraryBulkResult,
  type TrackingStatus,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { statusOrder, todayIso } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { NewTagDialog } from './editor/tags';

const addDays = (day: string, days: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

export function BulkMenu({
  icon: Icon,
  label,
  disabled,
  children,
}: {
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    // Not modal: a scroll lock would hide the page scrollbar and shift the centred, fixed bar.
    <Menu modal={false}>
      <MenuTrigger className="bulk-button" disabled={disabled}>
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="center" side="top">
        {children}
      </MenuContent>
    </Menu>
  );
}

/** Sticky action bar for the selected own library entries. */
export function BulkBar({
  selected,
  tags,
  lists,
  onClear,
  onClose,
}: {
  selected: string[];
  /** Own tags (names), most used first. */
  tags: string[];
  lists: CustomListSummary[];
  onClear: () => void;
  /** Leaves the selection mode. */
  onClose: () => void;
}) {
  const { t, tp, status, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [naming, setNaming] = useState(false);
  const run = async (action: LibraryBulkAction) => {
    setBusy(true);
    try {
      const result = await api<LibraryBulkResult>(
        '/library/bulk',
        { method: 'POST', body: JSON.stringify({ mediaIds: selected, action }) },
        session.csrfToken,
      );
      await Promise.all(
        [
          'library',
          'library-facets',
          'library-index',
          'library-stats',
          'entry',
          'lists',
          'tonight',
          'continue',
          'comeback-list',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
      toast(
        tp('bulk.result', result.updated) +
          (result.skipped ? ' · ' + tp('bulk.skipped', result.skipped) : ''),
      );
      setConfirm(false);
      setNaming(false);
      onClear();
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const today = todayIso();
  const none = selected.length === 0 || busy;
  return (
    <div className="bulk-bar" role="toolbar" aria-label={tp('bulk.count', selected.length)}>
      <span className="bulk-count" aria-live="polite">
        {tp('bulk.count', selected.length)}
      </span>
      <div className="bulk-actions">
        <BulkMenu icon={Eye} label={t('bulk.status')} disabled={none}>
          {statusOrder.map((value: TrackingStatus) => (
            <MenuItem key={value} onSelect={() => void run({ kind: 'status', status: value })}>
              {status(value)}
            </MenuItem>
          ))}
        </BulkMenu>
        <BulkMenu icon={Flag} label={t('bulk.priority')} disabled={none}>
          {[...planPriorities].reverse().map((value) => (
            <MenuItem key={value} onSelect={() => void run({ kind: 'priority', priority: value })}>
              {t(('plan.p' + value) as MessageKey)}
            </MenuItem>
          ))}
        </BulkMenu>
        <BulkMenu icon={AlarmClock} label={t('bulk.snooze')} disabled={none}>
          {(
            [
              ['plan.week', 7],
              ['plan.month', 30],
              ['plan.quarter', 91],
            ] as const
          ).map(([key, days]) => (
            <MenuItem
              key={key}
              onSelect={() => void run({ kind: 'snooze', snoozedUntil: addDays(today, days) })}
            >
              {t(key)}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => void run({ kind: 'snooze', snoozedUntil: null })}>
            {t('bulk.unsnooze')}
          </MenuItem>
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
        <BulkMenu icon={Hash} label={t('tags.bulk')} disabled={none}>
          {tags.length > 0 && <MenuLabel>{t('tags.bulkAdd')}</MenuLabel>}
          {tags.slice(0, 12).map((tag) => (
            <MenuItem
              key={'add-' + tag}
              onSelect={() => void run({ kind: 'tag', tag, mode: 'add' })}
            >
              #{tag}
            </MenuItem>
          ))}
          <MenuItem onSelect={() => setNaming(true)}>
            <Plus size={14} aria-hidden="true" /> {t('tags.newTitle')}
          </MenuItem>
          {tags.length > 0 && (
            <>
              <MenuSeparator />
              <MenuLabel>{t('tags.bulkRemove')}</MenuLabel>
              {tags.slice(0, 12).map((tag) => (
                <MenuItem
                  key={'remove-' + tag}
                  onSelect={() => void run({ kind: 'tag', tag, mode: 'remove' })}
                >
                  #{tag}
                </MenuItem>
              ))}
            </>
          )}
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
      <NewTagDialog
        open={naming}
        onOpenChange={setNaming}
        busy={busy}
        onSubmit={(tag) => void run({ kind: 'tag', tag, mode: 'add' })}
      />
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('bulk.removeTitle', { count: selected.length })}
        dismissible={!busy}
        closeLabel={t('common.close')}
      >
        <p>{t('bulk.removeText')}</p>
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
