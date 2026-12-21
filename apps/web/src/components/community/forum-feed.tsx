'use client';
import { usePosts, type FeedParams } from './forum-queries';
import { type ReactNode } from 'react';
import { Button, Select } from '@taleshelf/ui';
import { forumWindows, type ForumSort, type ForumWindow } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { ErrorState } from '../shared/feedback/states';
import { PostCard } from './forum-shared';

const sorts: { id: ForumSort; key: MessageKey }[] = [
  { id: 'hot', key: 'forum.sortHot' },
  { id: 'new', key: 'forum.sortNew' },
  { id: 'top', key: 'forum.sortTop' },
  { id: 'active', key: 'forum.sortActive' },
];
export function SortBar({
  sort,
  window,
  onSort,
  onWindow,
  children,
}: {
  sort: ForumSort;
  window: ForumWindow;
  onSort: (value: ForumSort) => void;
  onWindow: (value: ForumWindow) => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="forum-toolbar">
      <div className="forum-sorts" role="group" aria-label={t('forum.sortHot')}>
        {sorts.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={sort === item.id}
            onClick={() => onSort(item.id)}
          >
            {t(item.key)}
          </button>
        ))}
      </div>
      {sort === 'top' && (
        <div className="forum-window">
          <Select
            label={t('forum.sortTop')}
            value={window}
            onValueChange={(value) => onWindow(value as ForumWindow)}
            options={forumWindows.map((item) => ({
              value: item,
              label: t(('forum.window' + item[0]!.toUpperCase() + item.slice(1)) as MessageKey),
            }))}
          />
        </div>
      )}
      {children}
    </div>
  );
}
export function Feed({
  params,
  empty,
  showCommunity = true,
}: {
  params: FeedParams;
  empty: ReactNode;
  showCommunity?: boolean;
}) {
  const { t } = useI18n();
  const query = usePosts(params);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data)
    return (
      <div className="post-list" aria-busy="true">
        {[0, 1, 2].map((index) => (
          <div key={index} className="skeleton post-skeleton" />
        ))}
      </div>
    );
  if (!items.length) return <>{empty}</>;
  return (
    <>
      <div className="post-list">
        {items.map((post) => (
          <PostCard key={post.id} post={post} showCommunity={showCommunity} />
        ))}
      </div>
      {query.hasNextPage && (
        <div className="forum-more">
          <Button
            variant="secondary"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('forum.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}
