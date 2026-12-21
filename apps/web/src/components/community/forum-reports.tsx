'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { type ForumReport } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { EmptyState, ErrorState, LoginPrompt } from '../shared/feedback/states';
import { useForum } from './forum-shared';

export function ForumReports() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['forum', 'reports', session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () => api<{ items: ForumReport[] }>('/community/reports'),
  });
  if (!session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('forum.queueTitle')}
          text={t('forum.queueText')}
          returnTo="/community/reports"
        />
      </div>
    );
  const act = (report: ForumReport, action: 'remove' | 'dismiss') =>
    void send('/reports/' + report.id, 'POST', { action }).catch((failure: unknown) =>
      toast(error(failure), 'error'),
    );
  return (
    <div className="container page narrow">
      <header className="forum-hero is-compact">
        <div>
          <h1>{t('forum.queueTitle')}</h1>
          <p>{t('forum.queueText')}</p>
        </div>
      </header>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : query.data.items.length ? (
        <ul className="report-list">
          {query.data.items.map((report) => (
            <li key={report.id} className="panel">
              <div className="report-head">
                <Link href={'/community/c/' + report.community.slug}>
                  c/{report.community.slug}
                </Link>
                <span className="muted small">
                  {t('forum.reportedBy', { name: report.reporter.displayName })} ·{' '}
                  {f.relative(report.createdAt)}
                </span>
              </div>
              <p className="report-reason">„{report.reason}“</p>
              <Link
                href={
                  '/community/c/' +
                  report.community.slug +
                  '/' +
                  report.target.postId +
                  (report.target.kind === 'comment' ? '?comment=' + report.target.commentId : '')
                }
                className="report-target"
              >
                <strong>{report.target.title}</strong>
                {report.target.excerpt && <span>{report.target.excerpt}</span>}
              </Link>
              <div className="button-row">
                <Button size="sm" variant="danger" onClick={() => act(report, 'remove')}>
                  {t('forum.queueRemove')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => act(report, 'dismiss')}>
                  {t('forum.queueDismiss')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={ShieldCheck} title={t('forum.queueEmpty')} />
      )}
    </div>
  );
}
