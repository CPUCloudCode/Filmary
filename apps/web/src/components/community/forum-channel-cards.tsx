'use client';
import Link from 'next/link';
import { BadgeCheck } from 'lucide-react';
import { type ForumChannel } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { isOfficialSlug } from '../../lib/community';
import { CommunityBadges } from './community-extras';
import { ChannelAvatar } from './channel-avatar';
import { accentProps } from '../../lib/community-accent';

/** Name, description and rules in the viewer's language for official communities. */
export function useChannelText() {
  const { t } = useI18n();
  return (
    channel: Pick<ForumChannel, 'slug' | 'name' | 'description' | 'official'> & {
      rules?: string | null;
    },
  ) => {
    if (!channel.official || !isOfficialSlug(channel.slug))
      return { name: channel.name, description: channel.description, rules: channel.rules ?? null };
    const key = channel.slug;
    return {
      name: t(('forum.sys.' + key + '.name') as MessageKey),
      description: t(('forum.sys.' + key + '.description') as MessageKey),
      rules: channel.rules || t('forum.sys.rules'),
    };
  };
}

export function OfficialBadge() {
  const { t } = useI18n();
  return (
    <span className="channel-official" title={t('forum.officialHint')}>
      <BadgeCheck size={14} aria-hidden="true" />
      {t('forum.official')}
    </span>
  );
}

export function ChannelList({
  items,
  compact = false,
}: {
  items: ForumChannel[];
  compact?: boolean;
}) {
  const { tp } = useI18n();
  const text = useChannelText();
  return (
    <ul className={'channel-list' + (compact ? ' is-compact' : '')}>
      {items.map((channel) => {
        const { name, description } = text(channel);
        return (
          <li key={channel.slug} {...accentProps(channel.accent)}>
            <Link href={'/community/c/' + channel.slug} className="channel-row">
              <ChannelIcon channel={channel} />
              <span className="channel-row-text">
                <strong>
                  c/{channel.slug}
                  {channel.official && <BadgeCheck size={13} aria-hidden="true" />}
                </strong>
                <span>{compact ? tp('forum.members', channel.memberCount) : name}</span>
              </span>
              {!compact && (
                <span className="channel-row-count">
                  {tp('forum.members', channel.memberCount)}
                </span>
              )}
            </Link>
            {!compact && description && <p className="channel-row-desc">{description}</p>}
            {!compact && <CommunityBadges channel={channel} />}
          </li>
        );
      })}
    </ul>
  );
}
export function ChannelIcon({
  channel,
  large = false,
}: {
  channel: ForumChannel;
  large?: boolean;
}) {
  return <ChannelAvatar channel={channel} size={large ? 'lg' : 'md'} />;
}
