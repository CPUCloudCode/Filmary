'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Hash, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { libraryTag, TAGS_PER_ENTRY, type LibraryFacets } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { useToast } from '../../shared/feedback/toast';

/** Normalized tag or null (same rules as the API: lowercase, letters/digits first). */
export function parseTag(value: string) {
  const parsed = libraryTag.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Own tags with counts (shared cache with the library sidebar). */
export function useOwnTags() {
  const { session } = useSession();
  const viewer = session.user?.id ?? null;
  return useQuery({
    queryKey: ['library-facets', '/library', viewer, ''],
    enabled: !!viewer,
    queryFn: () => api<LibraryFacets>('/library/facets'),
    select: (data) => data.tags,
  });
}

/** Small private tag markers on own rows and tiles. */
export function TagBadges({ tags, max = 3 }: { tags: string[]; max?: number }) {
  const { t } = useI18n();
  if (!tags.length) return null;
  return (
    <>
      {tags.slice(0, max).map((tag) => (
        <span key={tag} className="tag-badge">
          #{tag}
        </span>
      ))}
      {tags.length > max && (
        <span className="tag-badge is-more" title={tags.slice(max).join(', ')}>
          {t('tags.more', { count: tags.length - max })}
        </span>
      )}
    </>
  );
}

/** Chip input inside the entry editor; every change is saved right away by the caller. */
export function TagEditor({
  tags,
  onChange,
}: {
  tags: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useI18n();
  const own = useOwnTags();
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState('');
  const full = tags.length >= TAGS_PER_ENTRY;
  const suggestions = (own.data ?? [])
    .map((item) => item.name)
    .filter((name) => !tags.includes(name));
  const add = (value: string) => {
    const tag = parseTag(value);
    if (!tag) {
      setProblem(value.trim() ? t('tags.invalid') : '');
      return;
    }
    setProblem('');
    setDraft('');
    if (!tags.includes(tag) && !full) onChange([...tags, tag]);
  };
  return (
    <div className="tag-editor">
      <ul className="tag-chips" aria-label={t('tags.title')}>
        {tags.map((tag) => (
          <li key={tag} className="tag-chip">
            #{tag}
            <button
              type="button"
              aria-label={t('tags.removeOne', { tag })}
              onClick={() => onChange(tags.filter((item) => item !== tag))}
            >
              <X size={12} />
            </button>
          </li>
        ))}
        {!full && (
          <li className="tag-input">
            <input
              type="text"
              list="own-tag-suggestions"
              value={draft}
              maxLength={40}
              placeholder={tags.length ? t('tags.addMore') : t('tags.placeholder')}
              aria-label={t('tags.add')}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                const value = event.target.value;
                if (value.endsWith(',')) add(value.slice(0, -1));
                else setDraft(value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  add(draft);
                } else if (event.key === 'Backspace' && !draft && tags.length)
                  onChange(tags.slice(0, -1));
              }}
              onBlur={() => draft && add(draft)}
            />
            <datalist id="own-tag-suggestions">
              {suggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </li>
        )}
      </ul>
      {problem ? (
        <p className="field-error">{problem}</p>
      ) : (
        <p className="field-hint">{full ? t('tags.full') : t('tags.hint')}</p>
      )}
    </div>
  );
}

/** Sidebar section of the own library: filter by tag, manage tags. */
export function TagNav({
  tags,
  current,
  onSelect,
}: {
  tags: LibraryFacets['tags'];
  current: string;
  onSelect: (tag: string) => void;
}) {
  const { t } = useI18n();
  const [managing, setManaging] = useState(false);
  if (!tags.length && !current) return null;
  return (
    <nav className="side-lists tag-nav" aria-label={t('tags.title')}>
      <p className="side-label tag-nav-head">
        {t('tags.title')}
        {tags.length > 0 && (
          <button
            type="button"
            className="icon-button small"
            aria-label={t('tags.manage')}
            title={t('tags.manage')}
            onClick={() => setManaging(true)}
          >
            <Settings2 size={14} />
          </button>
        )}
      </p>
      {tags.map((tag) => (
        <button
          key={tag.name}
          type="button"
          aria-current={current === tag.name ? 'true' : undefined}
          onClick={() => onSelect(current === tag.name ? '' : tag.name)}
        >
          <span>
            <Hash size={13} aria-hidden="true" />
            {tag.name}
          </span>
          <span className="count">{tag.count}</span>
        </button>
      ))}
      <TagManager
        open={managing}
        onOpenChange={setManaging}
        tags={tags}
        onRenamed={(from, to) => current === from && onSelect(to)}
        onRemoved={(tag) => current === tag && onSelect('')}
      />
    </nav>
  );
}

/** Rename (or merge) and delete own tags across the whole library. */
function TagManager({
  open,
  onOpenChange,
  tags,
  onRenamed,
  onRemoved,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  tags: LibraryFacets['tags'];
  onRenamed: (from: string, to: string) => void;
  onRemoved: (tag: string) => void;
}) {
  const { t, tp, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () =>
    Promise.all(
      ['library', 'library-facets', 'entry'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const rename = async (from: string) => {
    const to = parseTag(name);
    if (!to) return toast(t('tags.invalid'), 'error');
    setBusy(true);
    try {
      const result = await api<{ updated: number }>(
        '/library/tags/rename',
        { method: 'POST', body: JSON.stringify({ from, to }) },
        session.csrfToken,
      );
      await refresh();
      toast(
        tags.some((tag) => tag.name === to && to !== from)
          ? t('tags.merged', { from, to })
          : tp('tags.renamed', result.updated),
      );
      onRenamed(from, to);
      setEditing(null);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (tag: string) => {
    setBusy(true);
    try {
      const result = await api<{ updated: number }>(
        '/library/tags/remove',
        { method: 'POST', body: JSON.stringify({ tag }) },
        session.csrfToken,
      );
      await refresh();
      toast(tp('tags.removed', result.updated));
      onRemoved(tag);
      setConfirm(null);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('tags.manage')}
      size="sm"
      closeLabel={t('common.close')}
    >
      <p className="muted small">{t('tags.manageText')}</p>
      <ul className="tag-manager">
        {tags.map((tag) => (
          <li key={tag.name}>
            {editing === tag.name ? (
              <form
                className="tag-rename"
                onSubmit={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  void rename(tag.name);
                }}
              >
                <input
                  type="text"
                  value={name}
                  maxLength={40}
                  autoFocus
                  aria-label={t('tags.newName', { tag: tag.name })}
                  onChange={(event) => setName(event.target.value)}
                />
                <Button size="sm" type="submit" disabled={busy}>
                  {t('common.save')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                  {t('common.cancel')}
                </Button>
              </form>
            ) : confirm === tag.name ? (
              <div className="tag-rename">
                <span>{tp('tags.removeConfirm', tag.count)}</span>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => void remove(tag.name)}
                >
                  {t('tags.delete')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setConfirm(null)}>
                  {t('common.cancel')}
                </Button>
              </div>
            ) : (
              <>
                <span className="tag-manager-name">
                  #{tag.name} <span className="muted">({tag.count})</span>
                </span>
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={t('tags.rename', { tag: tag.name })}
                  onClick={() => {
                    setEditing(tag.name);
                    setName(tag.name);
                    setConfirm(null);
                  }}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="icon-button small is-danger"
                  aria-label={t('tags.deleteOne', { tag: tag.name })}
                  onClick={() => {
                    setConfirm(tag.name);
                    setEditing(null);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** "New tag" prompt for the bulk bar. */
export function NewTagDialog({
  open,
  onOpenChange,
  onSubmit,
  busy,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onSubmit: (tag: string) => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        onOpenChange(value);
        if (!value) {
          setName('');
          setProblem('');
        }
      }}
      title={t('tags.newTitle')}
      size="sm"
      closeLabel={t('common.close')}
    >
      <form
        className="tag-new-form"
        onSubmit={(event) => {
          // Rendered inside the title editor's form; keep the submit from reaching it.
          event.preventDefault();
          event.stopPropagation();
          const tag = parseTag(name);
          if (!tag) return setProblem(t('tags.invalid'));
          onSubmit(tag);
          setName('');
        }}
      >
        <label className="field">
          <span className="field-label">{t('tags.name')}</span>
          <input
            type="text"
            value={name}
            maxLength={40}
            autoFocus
            placeholder={t('tags.placeholder')}
            aria-invalid={problem ? true : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          {problem ? (
            <span className="field-error">{problem}</span>
          ) : (
            <span className="field-hint">{t('tags.hint')}</span>
          )}
        </label>
        <div className="button-row end">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy}>
            <Plus size={15} /> {t('tags.add')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
