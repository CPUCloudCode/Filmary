'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ListPlus, Lock, Pencil, Route, Share2, Trash2, UsersRound, X } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type { CustomListDetail, CustomListSummary } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { scoreTone, statusTone, year } from '../../lib/format';
import { useActions } from '../../lib/hooks';
import { routeFromListHref } from '../../lib/route-draft';
import { useScore } from '../../lib/score';
import { useI18n } from '../../i18n';
import { PublishListButton } from '../lists/publish-button';
import { useSession } from '../shell/providers';
import { Avatar, PosterImage } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { mediaHref } from '../../lib/links';
import { LeaveListButton, ShareListDialog } from './shared-lists';

export type View = 'list' | 'grid';

export function ListDialog({
  open,
  onOpenChange,
  list,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  list?: CustomListSummary;
  onSaved?: (list: CustomListSummary) => void;
}) {
  const { t, error: describe } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [name, setName] = useState(list?.name ?? '');
  const [description, setDescription] = useState(list?.description ?? '');
  const [hidden, setHidden] = useState(list?.private ?? false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!open) return;
    setName(list?.name ?? '');
    setDescription(list?.description ?? '');
    setHidden(list?.private ?? false);
    setProblem('');
  }, [open, list]);
  async function submit() {
    setBusy(true);
    setProblem('');
    try {
      const value = { name: name.trim(), description: description.trim(), private: hidden };
      const saved = list
        ? await actions.updateList(list.id, value)
        : await actions.createList(value);
      toast(list ? t('lists.saved') : t('lists.created', { name: saved.name }));
      onSaved?.(saved);
      onOpenChange(false);
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={list ? t('lists.edit') : t('lists.new')}
      size="sm"
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="field">
          <label htmlFor="list-name">{t('lists.name')}</label>
          <input
            id="list-name"
            value={name}
            maxLength={60}
            required
            placeholder={t('lists.newPlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="list-description">{t('lists.description')}</label>
          <textarea
            id="list-description"
            rows={3}
            maxLength={500}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(event) => setHidden(event.target.checked)}
          />
          <Lock size={14} /> {t('lists.privateLabel')}
        </label>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <div className="button-row end">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function CustomListView({
  id,
  source,
  readOnly,
  view,
  onDeleted,
}: {
  id: string;
  source: string;
  readOnly: boolean;
  view: View;
  onDeleted: () => void;
}) {
  const { t, tp, f, status, typeLabel, error: describe } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const score = useScore();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sharing, setSharing] = useState(false);
  const query = useQuery({
    queryKey: ['list', source, id, session.user?.id ?? null],
    queryFn: () => api<CustomListDetail>(source + '/' + id),
  });
  if (query.isPending) return <div className="skeleton skeleton-block" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const list = query.data;
  const manage = !readOnly && list.canManage;
  const editable = !readOnly && list.canEdit;
  const route = list.count > 1 && (
    <Button asChild variant="secondary" size="sm">
      <Link href={routeFromListHref({ own: true, id: list.id })}>
        <Route size={14} aria-hidden="true" /> {t('routes.fromList')}
      </Link>
    </Button>
  );
  async function remove(mediaId: string, title: string) {
    try {
      await actions.removeFromList(list.id, mediaId);
      toast(t('lists.itemRemoved', { title, list: list.name }));
    } catch (failure) {
      toast(describe(failure), 'error');
    }
  }
  return (
    <section className="custom-list" aria-labelledby="custom-list-title">
      <header className="custom-list-head">
        <div>
          <h2 id="custom-list-title">
            {list.name}
            {list.private && <Lock size={15} aria-label={t('lists.private')} />}
          </h2>
          <p className="muted small">
            {tp('common.titles', list.count)} ·{' '}
            {t('lists.updated', { date: f.date(list.updatedAt) ?? '' })}
          </p>
          {list.shared && (
            <p className="custom-list-share muted small">
              <UsersRound size={14} aria-hidden="true" />
              {!list.shared.mine && (
                <>
                  <Avatar
                    name={list.shared.owner.displayName}
                    src={list.shared.owner.avatarUrl}
                    size="xs"
                  />
                  {t('sharedLists.ownerLine', { name: list.shared.owner.displayName })}
                  {' · '}
                </>
              )}
              {tp('sharedLists.memberCount', list.shared.members)}
            </p>
          )}
          {list.description && <p className="custom-list-description">{list.description}</p>}
        </div>
        {editable && !manage && (
          <div className="button-row">
            {route}
            <LeaveListButton list={list} onLeft={onDeleted} />
          </div>
        )}
        {manage && (
          <div className="button-row">
            {list.count > 1 && <PublishListButton kind="media" id={list.id} />}
            {route}
            <Button variant="secondary" size="sm" onClick={() => setSharing(true)}>
              <Share2 size={14} /> {t('sharedLists.share')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              <Pencil size={14} /> {t('common.edit')}
            </Button>
            <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>
              <Trash2 size={14} /> {t('common.remove')}
            </Button>
          </div>
        )}
      </header>
      {list.items.length === 0 ? (
        <EmptyState icon={ListPlus} title={t('lists.emptyTitle')}>
          <p>{editable ? t('lists.emptyText') : t('lists.emptyOther')}</p>
        </EmptyState>
      ) : view === 'grid' ? (
        <ul className="lib-grid">
          {list.items.map(({ media, entry }) => (
            <li key={media.id} className="lib-tile">
              <div className="lib-tile-cover">
                <Link href={mediaHref(media)} aria-label={media.title}>
                  <PosterImage path={media.posterPath} title={media.title} type={media.type} />
                </Link>
                {entry?.status && (
                  <span
                    className={'lib-tile-status tone-' + statusTone[entry.status]}
                    title={status(entry.status, media.type)}
                  />
                )}
                {entry?.rating != null && (
                  <span className={'lib-tile-score score-' + scoreTone(entry.rating)}>
                    {score.show(entry.rating)}
                  </span>
                )}
                {editable && (
                  <button
                    type="button"
                    className="lib-tile-edit"
                    onClick={() => void remove(media.id, media.title)}
                    aria-label={t('lists.removeItem', { title: media.title })}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <span className="lib-tile-title">{media.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <table className="lib-table">
          <thead>
            <tr>
              <th scope="col" className="col-title" colSpan={2}>
                {t('lib.colTitle')}
              </th>
              <th scope="col" className="col-score">
                {t('lib.colScore')}
              </th>
              <th scope="col" className="col-type">
                {t('lib.colType')}
              </th>
              <th scope="col" className="col-updated">
                {t('lists.added')}
              </th>
              <th scope="col" className="col-actions">
                <span className="sr-only">{t('lib.colActions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.items.map(({ media, entry, addedAt, addedBy }) => (
              <tr key={media.id}>
                <td className="col-cover">
                  <Link
                    href={mediaHref(media)}
                    tabIndex={-1}
                    aria-hidden="true"
                    className="lib-cover"
                  >
                    <PosterImage
                      path={media.posterPath}
                      title={media.title}
                      type={media.type}
                      size="w92"
                    />
                  </Link>
                </td>
                <td className="col-title">
                  <Link href={mediaHref(media)} className="lib-title">
                    {media.title}
                  </Link>
                  <span className="lib-meta">
                    {entry?.status && (
                      <span
                        className={'status-dot tone-' + statusTone[entry.status]}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {entry?.status ? status(entry.status, media.type) : t('lists.notListed')}
                    </span>
                    <span className="lib-meta-extra">
                      {[year(media.releaseDate), media.genres[0]]
                        .filter(Boolean)
                        .map((part) => ' · ' + part)}
                    </span>
                  </span>
                </td>
                <td className={'col-score score-' + scoreTone(entry?.rating ?? null)}>
                  {entry?.rating != null ? (
                    score.show(entry.rating)
                  ) : (
                    <span className="muted">–</span>
                  )}
                </td>
                <td className="col-type">{typeLabel(media.type)}</td>
                <td className="col-updated">
                  {f.date(addedAt, true)}
                  {addedBy && (
                    <small className="custom-list-by">
                      {t('sharedLists.addedBy', { name: addedBy.displayName })}
                    </small>
                  )}
                </td>
                <td className="col-actions">
                  {editable && (
                    <button
                      type="button"
                      className="icon-button small"
                      onClick={() => void remove(media.id, media.title)}
                      aria-label={t('lists.removeItem', { title: media.title })}
                    >
                      <X size={15} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {manage && (
        <>
          <ShareListDialog list={list} open={sharing} onOpenChange={setSharing} />
          <ListDialog open={editing} onOpenChange={setEditing} list={list} />
          <Dialog
            open={confirm}
            onOpenChange={setConfirm}
            title={t('lists.deleteTitle', { name: list.name })}
            size="sm"
          >
            <p className="muted">{t('lists.deleteText')}</p>
            <div className="button-row end">
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() =>
                  void actions
                    .deleteList(list.id)
                    .then(() => {
                      toast(t('lists.deleted', { name: list.name }));
                      setConfirm(false);
                      onDeleted();
                    })
                    .catch((failure: unknown) => toast(describe(failure), 'error'))
                }
              >
                <Trash2 size={15} /> {t('common.remove')}
              </Button>
            </div>
          </Dialog>
        </>
      )}
    </section>
  );
}
