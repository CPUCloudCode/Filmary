'use client';
import Link from 'next/link';
import { MessagesSquare, PenSquare } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../i18n';
import { FlairChip, threadHref } from './forum-shared';
import { usePosts } from './forum-queries';

export function ForumDiscussions({
  media,
  book,
  person,
}: {
  media?: string;
  book?: string;
  person?: string;
}) {
  const { t, tp, f } = useI18n();
  const query = usePosts({ sort: 'top', t: 'all', media, book, person });
  const items = query.data?.pages[0]?.items.slice(0, 5) ?? [];
  const filter = media ? 'media=' + media : book ? 'book=' + book : 'person=' + person;
  return (
    <section className="detail-section forum-discussions" aria-labelledby="discussions-title">
      <div className="section-head">
        <h2 id="discussions-title">
          <MessagesSquare size={18} aria-hidden="true" /> {t('forum.discussions')}
        </h2>
        <div className="button-row">
          {items.length > 0 && (
            <Link href={'/community?' + filter} className="section-link">
              {t('forum.viewAllDiscussions')}
            </Link>
          )}
          <Button asChild size="sm" variant="secondary">
            <Link href={'/community/submit?' + filter}>
              <PenSquare size={15} /> {t('forum.startDiscussion')}
            </Link>
          </Button>
        </div>
      </div>
      {!query.data ? (
        <div className="skeleton discussion-skeleton" />
      ) : items.length ? (
        <ul className="discussion-list">
          {items.map((post) => (
            <li key={post.id}>
              <Link href={threadHref(post)} className="discussion-row">
                <span className="discussion-score">{f.number(post.score)}</span>
                <span className="discussion-text">
                  <strong>{post.title}</strong>
                  <span>
                    c/{post.community.slug} · {tp('forum.comments', post.commentCount)} ·{' '}
                    {f.relative(post.createdAt)}
                  </span>
                </span>
                <FlairChip flair={post.flair} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('forum.discussionsEmpty')}</p>
      )}
    </section>
  );
}
