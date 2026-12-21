'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type { PublicProfile, UserPage, UserRef } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { ProfileShell } from './profile';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { accentProps } from '../../lib/community-accent';

export function UserTiles({ items }: { items: (UserRef & { bio?: string })[] }) {
  return (
    <ul className="user-tiles">
      {items.map((user) => (
        <li key={user.username}>
          <Link href={'/u/' + user.username} className="user-tile" {...accentProps(user.accent)}>
            <Avatar name={user.displayName} src={user.avatarUrl} size="lg" />
            <span className="user-tile-text">
              <strong>{user.displayName}</strong>
              <span>@{user.username}</span>
              {user.bio && <span className="user-tile-bio">{user.bio}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
type View = 'following' | 'followers' | 'mutual' | 'friends';
function SocialTab({ profile }: { profile: PublicProfile }) {
  const { t } = useI18n();
  const params = useSearchParams();
  const raw = params.get('view');
  const view: View =
    raw === 'followers' || raw === 'mutual' || raw === 'friends' ? raw : 'following';
  const base = '/u/' + profile.username + '/social';
  const following = useQuery({
    queryKey: ['user-people', profile.username, 'following'],
    queryFn: () => api<UserPage>('/users/' + profile.username + '/following'),
  });
  const followers = useQuery({
    queryKey: ['user-people', profile.username, 'followers'],
    queryFn: () => api<UserPage>('/users/' + profile.username + '/followers'),
  });
  const friends = useQuery({
    queryKey: ['user-people', profile.username, 'friends'],
    enabled: view === 'friends',
    queryFn: () => api<UserPage>('/users/' + profile.username + '/friends'),
  });
  const views: { id: View; key: MessageKey }[] = [
    { id: 'following', key: 'social.tabFollowing' },
    { id: 'followers', key: 'social.tabFollowers' },
    { id: 'friends', key: 'social.tabFriends' },
    { id: 'mutual', key: 'social.tabMutual' },
  ];
  const followerNames = new Set(followers.data?.items.map((user) => user.username));
  const items =
    view === 'following'
      ? following.data?.items
      : view === 'followers'
        ? followers.data?.items
        : view === 'friends'
          ? friends.data?.items
          : following.data?.items.filter((user) => followerNames.has(user.username));
  const query = view === 'followers' ? followers : view === 'friends' ? friends : following;
  return (
    <div className="social-layout">
      <nav className="social-nav" aria-label={t('profile.tabSocial')}>
        {views.map((item) => (
          <Link
            key={item.id}
            href={base + (item.id === 'following' ? '' : '?view=' + item.id)}
            aria-current={view === item.id ? 'page' : undefined}
            scroll={false}
          >
            {t(item.key)}
          </Link>
        ))}
        {profile.isSelf && (
          <Button asChild variant="secondary" size="sm" className="social-find">
            <Link href="/search?type=user">
              <Search size={15} /> {t('social.find')}
            </Link>
          </Button>
        )}
      </nav>
      <div className="social-main">
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !items ? (
          <div className="skeleton skeleton-block" />
        ) : items.length === 0 ? (
          <EmptyState icon={Users} title={t('social.emptyTitle')}>
            <p>
              {profile.isSelf
                ? view === 'followers'
                  ? t('social.emptyFollowersSelf')
                  : view === 'friends'
                    ? t('social.emptyFriendsSelf')
                    : t('social.emptySelf')
                : t('social.emptyOther')}
            </p>
          </EmptyState>
        ) : (
          <UserTiles items={items} />
        )}
      </div>
    </div>
  );
}
export function ProfileSocial({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="social">
      {(profile) => <SocialTab profile={profile} />}
    </ProfileShell>
  );
}
