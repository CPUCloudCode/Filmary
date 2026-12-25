'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Globe } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import type { PublishedListPublication } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { listHref, proposalHref } from './list-parts';

/** On an own list: publish it, or go to where its publication stands. */
export function PublishListButton({ kind, id }: { kind: 'media' | 'book'; id: string }) {
  const { t } = useI18n();
  const { session } = useSession();
  const { data } = useQuery({
    queryKey: ['published-list', 'publication', kind, id, session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () =>
      api<PublishedListPublication>(
        '/public-lists/publication?' + new URLSearchParams({ kind, id }),
      ),
  });
  if (!data) return null;
  const from = new URLSearchParams({ source: kind + ':' + id });
  const [href, label] = data.proposalId
    ? [proposalHref(data.proposalId), 'plist.inReview' as const]
    : data.listId
      ? data.changed
        ? ['/lists/new?list=' + data.listId + '&' + from, 'plist.updatePublished' as const]
        : [
            listHref(data.listId),
            data.official ? ('plist.officialLong' as const) : ('plist.viewPublished' as const),
          ]
      : ['/lists/new?' + from, 'plist.publish' as const];
  return (
    <Button asChild variant="secondary" size="sm">
      <Link href={href}>
        <Globe size={14} aria-hidden="true" /> {t(label)}
      </Link>
    </Button>
  );
}
