'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { api } from '@taleshelf/ui/api';
import {
  PUBLISHED_LIST_LIMITS as LIMITS,
  publishedListTagGroups,
  publishedListTagsFrom,
  type PublishedListKind,
  type PublishedListTag,
  type PublishedListTagCount,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';

/** Adds or removes a tag; always in the order of the vocabulary. */
const toggled = (tags: PublishedListTag[], tag: PublishedListTag) =>
  publishedListTagsFrom(tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag]);
export const tagsHref = (tags: PublishedListTag[]) =>
  '/search?' + new URLSearchParams({ type: 'lists', tags: tags.join(',') });

/** Optional tags in the editor, by group. */
export function ListTagPicker({
  tags,
  onChange,
}: {
  tags: PublishedListTag[];
  onChange: (tags: PublishedListTag[]) => void;
}) {
  const { t } = useI18n();
  const full = tags.length >= LIMITS.tags;
  return (
    <section className="plist-tag-picker" aria-labelledby="plist-tags-title">
      <h2 id="plist-tags-title">
        {t('plist.tags')}{' '}
        <span className="muted">
          {tags.length}/{LIMITS.tags}
        </span>
      </h2>
      <p className="field-hint">{t('plist.tagsHint', { count: LIMITS.tags })}</p>
      {(Object.keys(publishedListTagGroups) as (keyof typeof publishedListTagGroups)[]).map(
        (group) => (
          <div key={group}>
            <span className="field-label" id={'plist-tags-' + group}>
              {t(`plist.tagGroup.${group}`)}
            </span>
            <div className="chip-picker" role="group" aria-labelledby={'plist-tags-' + group}>
              {publishedListTagGroups[group].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="chip"
                  aria-pressed={tags.includes(tag)}
                  disabled={full && !tags.includes(tag)}
                  onClick={() => onChange(toggled(tags, tag))}
                >
                  {t(`plist.tag.${tag}`)}
                </button>
              ))}
            </div>
          </div>
        ),
      )}
    </section>
  );
}

/** Narrows the lists down; offers only tags that still lead to a list. */
export function ListTagFilter({
  tags,
  kind,
  q,
  onChange,
}: {
  tags: PublishedListTag[];
  kind: PublishedListKind | null;
  q: string;
  onChange: (tags: PublishedListTag[]) => void;
}) {
  const { t, tp } = useI18n();
  const { session, loading } = useSession();
  const { data } = useQuery({
    queryKey: ['published-list', 'tags', kind, q, tags.join(), session.user?.id ?? null],
    enabled: !loading,
    placeholderData: (previous) => previous,
    queryFn: () =>
      api<{ items: PublishedListTagCount[] }>(
        '/public-lists/tags?' +
          new URLSearchParams({
            ...(kind ? { kind } : {}),
            ...(q ? { q } : {}),
            ...(tags.length ? { tags: tags.join() } : {}),
          }),
      ),
  });
  const counts = new Map(data?.items.map((item) => [item.tag, item.count]));
  const shown = [
    ...tags,
    ...(data?.items ?? []).map((item) => item.tag).filter((tag) => !tags.includes(tag)),
  ];
  if (!shown.length) return null;
  return (
    <div className="plist-tag-filter">
      <div className="chip-picker" role="group" aria-label={t('plist.tagFilter')}>
        {shown.map((tag) => {
          const active = tags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              className="chip"
              aria-pressed={active}
              disabled={!active && tags.length >= LIMITS.tags}
              onClick={() => onChange(toggled(tags, tag))}
            >
              {t(`plist.tag.${tag}`)}
              {active ? (
                <X size={13} aria-hidden="true" />
              ) : (
                <span className="plist-tag-count">
                  <span aria-hidden="true">{counts.get(tag) ?? 0}</span>
                  <span className="sr-only">{tp('plist.tagCount', counts.get(tag) ?? 0)}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      {tags.length > 0 && (
        <button type="button" className="text-button" onClick={() => onChange([])}>
          {t('common.reset')}
        </button>
      )}
    </div>
  );
}

/** Tags of a list; each leads to the lists that carry it, unless `plain`. */
export function ListTags({ tags, plain = false }: { tags: PublishedListTag[]; plain?: boolean }) {
  const { t } = useI18n();
  if (!tags.length) return null;
  return (
    <ul className="plist-tags" aria-label={t('plist.tags')}>
      {tags.map((tag) => (
        <li key={tag}>
          {plain ? (
            <span className="chip">{t(`plist.tag.${tag}`)}</span>
          ) : (
            <Link href={tagsHref([tag])} className="chip">
              {t(`plist.tag.${tag}`)}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
