'use client';
import Link from 'next/link';
import { useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { type ForumSort, type ForumWindow } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { EmptyState } from '../shared/feedback/states';
import { ProfileShell } from '../profile/profile';
import { Feed, SortBar } from './forum-feed';

export function ProfileForum({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="community">
      {(profile) => <ProfilePosts username={profile.username} isSelf={profile.isSelf} />}
    </ProfileShell>
  );
}
function ProfilePosts({ username, isSelf }: { username: string; isSelf: boolean }) {
  const { t } = useI18n();
  const [sort, setSort] = useState<ForumSort>('new');
  const [window, setWindow] = useState<ForumWindow>('all');
  return (
    <div className="forum-main profile-forum">
      <SortBar sort={sort} window={window} onSort={setSort} onWindow={setWindow} />
      <Feed
        params={{ author: username, sort, t: window }}
        empty={
          <EmptyState icon={MessagesSquare} title={t('forum.profileEmpty')}>
            {isSelf && (
              <>
                <p>{t('forum.profileEmptySelf')}</p>
                <Button asChild>
                  <Link href="/community/submit">{t('forum.newPost')}</Link>
                </Button>
              </>
            )}
          </EmptyState>
        }
      />
    </div>
  );
}
