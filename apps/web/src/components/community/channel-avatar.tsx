'use client';
import {
  BookOpen,
  Brain,
  Clapperboard,
  Crown,
  Drama,
  Film,
  Flame,
  Gamepad2,
  Ghost,
  Globe,
  Heart,
  Laugh,
  Lightbulb,
  Megaphone,
  MessagesSquare,
  Music,
  PawPrint,
  Popcorn,
  Projector,
  Rocket,
  Search,
  Skull,
  Sparkles,
  Star,
  Swords,
  Telescope,
  Ticket,
  Trophy,
  Tv,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react';
import { channelIcons, type ChannelIcon, type CommunityAccent } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { accentProps } from '../../lib/community-accent';

export const channelIconGlyphs: Record<ChannelIcon, LucideIcon> = {
  clapperboard: Clapperboard,
  film: Film,
  tv: Tv,
  popcorn: Popcorn,
  ticket: Ticket,
  projector: Projector,
  drama: Drama,
  messages: MessagesSquare,
  star: Star,
  sparkles: Sparkles,
  heart: Heart,
  flame: Flame,
  ghost: Ghost,
  skull: Skull,
  rocket: Rocket,
  telescope: Telescope,
  swords: Swords,
  laugh: Laugh,
  wand: WandSparkles,
  search: Search,
  brain: Brain,
  lightbulb: Lightbulb,
  megaphone: Megaphone,
  music: Music,
  trophy: Trophy,
  globe: Globe,
  book: BookOpen,
  gamepad: Gamepad2,
  paw: PawPrint,
  crown: Crown,
};

/** Community picture: the uploaded image, otherwise the chosen icon on the accent colour. */
export function ChannelAvatar({
  channel,
  size = 'md',
}: {
  channel: { icon: ChannelIcon; image: string | null; accent?: CommunityAccent };
  size?: 'sm' | 'md' | 'lg';
}) {
  const Glyph = channelIconGlyphs[channel.icon] ?? Clapperboard;
  return (
    <span
      className={
        'channel-icon' +
        (size === 'lg' ? ' is-large' : size === 'sm' ? ' is-small' : '') +
        (channel.image ? ' has-image' : '')
      }
      {...accentProps(channel.accent)}
      aria-hidden="true"
    >
      {channel.image ? (
        <img src={channel.image} alt="" loading="lazy" decoding="async" />
      ) : (
        <Glyph size={size === 'lg' ? 40 : size === 'sm' ? 13 : 20} strokeWidth={2} />
      )}
    </span>
  );
}

/** Radio grid of the curated icons, previewed on the chosen accent colour. */
export function ChannelIconPicker({
  value,
  accent,
  onChange,
}: {
  value: ChannelIcon;
  accent: CommunityAccent;
  onChange: (icon: ChannelIcon) => void;
}) {
  const { t } = useI18n();
  return (
    <fieldset className="field">
      <legend className="field-label">{t('forum.fieldIcon')}</legend>
      <div className="channel-icon-grid" {...accentProps(accent)}>
        {channelIcons.map((icon) => {
          const Glyph = channelIconGlyphs[icon];
          const label = t(('forum.icon.' + icon) as MessageKey);
          return (
            <label key={icon} className="channel-icon-option" title={label}>
              <input
                type="radio"
                name="channel-icon"
                value={icon}
                checked={value === icon}
                onChange={() => onChange(icon)}
              />
              <span aria-hidden="true">
                <Glyph size={18} />
              </span>
              <span className="sr-only">{label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
