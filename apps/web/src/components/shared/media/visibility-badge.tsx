'use client';
import { Globe2, Lock, Users } from 'lucide-react';
import { useI18n } from '../../../i18n';

type Visibility = 'PUBLIC' | 'FOLLOWERS' | 'PRIVATE';
const tone: Record<Visibility, string> = {
  PUBLIC: 'is-public',
  FOLLOWERS: 'is-friends',
  PRIVATE: 'is-private',
};
/** Who can see something, always in the same colours: public green, friends blue, private red. */
export function VisibilityBadge({ value, tip }: { value: Visibility; tip?: string }) {
  const { t } = useI18n();
  const Icon = value === 'PUBLIC' ? Globe2 : value === 'FOLLOWERS' ? Users : Lock;
  return (
    <span
      className={'private-tag ' + tone[value]}
      {...(tip ? { tabIndex: 0, 'data-tip': tip, 'aria-description': tip } : {})}
    >
      <Icon size={12} aria-hidden="true" />
      {t(
        value === 'PUBLIC'
          ? 'settings.visPublic'
          : value === 'FOLLOWERS'
            ? 'settings.visFollowers'
            : 'common.private',
      )}
    </span>
  );
}
