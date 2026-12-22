'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowBigUp,
  BookMarked,
  BookOpen,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Flame,
  Hourglass,
  ListChecks,
  ListVideo,
  Lock,
  MessageCircle,
  MessagesSquare,
  PenLine,
  Pin,
  Popcorn,
  Sparkles,
  Star,
  Trophy,
  Tv,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import {
  MILESTONE_FEATURED_MAX,
  milestoneThresholds,
  type MilestoneBadge as Badge,
  type MilestoneCategory,
  type MilestoneSummary,
  type MilestoneTrack,
  type PublicProfile,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useActions } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { AuraPanel } from './aura';

/* ---------- data ---------- */

export function useMilestones(username: string, enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['user-milestones', username, session.user?.id ?? null],
    enabled,
    staleTime: 60_000,
    queryFn: () => api<MilestoneSummary>('/users/' + username + '/milestones'),
  });
}

const categoryMeta: Record<
  MilestoneCategory,
  { icon: LucideIcon; name: MessageKey; desc: MessageKey; about: MessageKey }
> = {
  movies: {
    icon: Clapperboard,
    name: 'ms.catMovies',
    desc: 'ms.descMovies',
    about: 'ms.aboutMovies',
  },
  cinema: {
    icon: Popcorn,
    name: 'ms.catCinema',
    desc: 'ms.descCinema',
    about: 'ms.aboutCinema',
  },
  shows: { icon: Tv, name: 'ms.catShows', desc: 'ms.descShows', about: 'ms.aboutShows' },
  episodes: {
    icon: ListVideo,
    name: 'ms.catEpisodes',
    desc: 'ms.descEpisodes',
    about: 'ms.aboutEpisodes',
  },
  days: { icon: Hourglass, name: 'ms.catDays', desc: 'ms.descDays', about: 'ms.aboutDays' },
  streak: { icon: Flame, name: 'ms.catStreak', desc: 'ms.descStreak', about: 'ms.aboutStreak' },
  books: { icon: BookMarked, name: 'ms.catBooks', desc: 'ms.descBooks', about: 'ms.aboutBooks' },
  pages: { icon: BookOpen, name: 'ms.catPages', desc: 'ms.descPages', about: 'ms.aboutPages' },
  ratings: {
    icon: Star,
    name: 'ms.catRatings',
    desc: 'ms.descRatings',
    about: 'ms.aboutRatings',
  },
  lists: { icon: ListChecks, name: 'ms.catLists', desc: 'ms.descLists', about: 'ms.aboutLists' },
  followers: {
    icon: Users,
    name: 'ms.catFollowers',
    desc: 'ms.descFollowers',
    about: 'ms.aboutFollowers',
  },
  reviews: {
    icon: PenLine,
    name: 'ms.catReviews',
    desc: 'ms.descReviews',
    about: 'ms.aboutReviews',
  },
  posts: {
    icon: MessagesSquare,
    name: 'ms.catPosts',
    desc: 'ms.descPosts',
    about: 'ms.aboutPosts',
  },
  comments: {
    icon: MessageCircle,
    name: 'ms.catComments',
    desc: 'ms.descComments',
    about: 'ms.aboutComments',
  },
  karma: { icon: ArrowBigUp, name: 'ms.catKarma', desc: 'ms.descKarma', about: 'ms.aboutKarma' },
};
const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
function compact(value: number) {
  if (value < 1000) return String(value);
  const thousands = value / 1000;
  return (Number.isInteger(thousands) ? thousands : thousands.toFixed(1)) + 'K';
}

/* ---------- badge artwork ---------- */

type Material = { metal: string[]; face: [string, string]; ink: string; glow: string };
/** Tier 1–7: bronze, silver, gold, emerald, sapphire, ruby, prism. */
const materials: Material[] = [
  {
    metal: ['#ffe2c4', '#d38c55', '#7a3f19', '#c47a43'],
    face: ['#4d2b17', '#1c0f08'],
    ink: '#ffd8b2',
    glow: '#e0894a',
  },
  {
    metal: ['#ffffff', '#c6cfdb', '#5b6677', '#aeb9c8'],
    face: ['#343c4d', '#11151d'],
    ink: '#f2f6fc',
    glow: '#b9c6d8',
  },
  {
    metal: ['#fff7c9', '#f7c234', '#8f5c00', '#e0a71c'],
    face: ['#4c3608', '#1b1202'],
    ink: '#ffe891',
    glow: '#f5bd2e',
  },
  {
    metal: ['#d1ffe8', '#3ad893', '#0a5a37', '#2bbf7d'],
    face: ['#0f402c', '#04160e'],
    ink: '#b6ffd8',
    glow: '#33d18b',
  },
  {
    metal: ['#dcedff', '#579bff', '#0f2c85', '#3f86f5'],
    face: ['#142a66', '#050c25'],
    ink: '#c8e3ff',
    glow: '#4d94ff',
  },
  {
    metal: ['#ffdbe5', '#ff4f7c', '#7a0625', '#e8365f'],
    face: ['#5a112d', '#1f040d'],
    ink: '#ffcad8',
    glow: '#ff4775',
  },
  {
    metal: ['#ffa3e3', '#a08fff', '#59dbff', '#8dffc4', '#ffe783'],
    face: ['#2a1852', '#090516'],
    ink: '#ffffff',
    glow: '#b48cff',
  },
];
const point = (cx: number, cy: number, r: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return (cx + r * Math.cos(angle)).toFixed(2) + ',' + (cy + r * Math.sin(angle)).toFixed(2);
};
/** Star polygon alternating outer and inner radius. */
function star(points: number, outer: number, inner: number, rotate = -90) {
  return (
    'M' +
    Array.from({ length: points * 2 }, (_, index) =>
      point(50, 50, index % 2 ? inner : outer, rotate + (index * 180) / points),
    ).join('L') +
    'Z'
  );
}
function polygon(sides: number, radius: number, rotate = -90) {
  return (
    'M' +
    Array.from({ length: sides }, (_, index) =>
      point(50, 50, radius, rotate + (index * 360) / sides),
    ).join('L') +
    'Z'
  );
}
const circle = (radius: number) =>
  `M${50 - radius},50a${radius},${radius} 0 1,0 ${radius * 2},0a${radius},${radius} 0 1,0 ${-radius * 2},0Z`;
/** Silhouette grows with the tier: medal → hexagon → star shield → sunburst. */
function shapes(tier: number) {
  if (tier <= 2) return { frame: star(30, 48, 45.2), face: circle(37.5), inner: circle(33) };
  if (tier <= 4) return { frame: polygon(6, 48.5), face: polygon(6, 39), inner: polygon(6, 34) };
  if (tier <= 6)
    return { frame: star(8, 49.5, 42.5, -67.5), face: polygon(8, 37.5, -67.5), inner: circle(32) };
  return { frame: star(12, 49.5, 39.5), face: circle(35.5), inner: circle(31) };
}

export function MilestoneBadge({
  category,
  tier,
  threshold,
  size = 64,
  locked = false,
  ribbon = false,
  label,
  className,
}: {
  category: MilestoneCategory;
  tier: number;
  threshold?: number;
  size?: number;
  locked?: boolean;
  ribbon?: boolean;
  /** Accessible name; without it the badge is decorative. */
  label?: string;
  className?: string;
}) {
  const raw = useId().replace(/:/g, '');
  const id = (name: string) => 'ms' + raw + name;
  const level = Math.min(7, Math.max(1, tier));
  const material = materials[level - 1]!;
  const { frame, face, inner } = shapes(level);
  const Icon = categoryMeta[category].icon;
  const showRibbon = ribbon && threshold !== undefined;
  const iconSize = showRibbon ? 34 : 40;
  const iconY = showRibbon ? 24 : 30;
  const style = { width: size, height: size, '--ms-glow': material.glow } as CSSProperties;
  return (
    <span
      className={
        'ms-badge tier-' +
        level +
        (locked ? ' is-locked' : '') +
        (size < 48 ? ' is-small' : '') +
        (className ? ' ' + className : '')
      }
      style={style}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        <defs>
          <linearGradient id={id('metal')} x1="0.1" y1="0" x2="0.9" y2="1">
            {material.metal.map((color, index) => (
              <stop key={index} offset={index / (material.metal.length - 1)} stopColor={color} />
            ))}
          </linearGradient>
          <linearGradient id={id('edge')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={material.metal[0]} />
            <stop offset="1" stopColor={material.metal[2]} />
          </linearGradient>
          <radialGradient id={id('face')} cx="0.5" cy="0.32" r="0.75">
            <stop offset="0" stopColor={material.face[0]} />
            <stop offset="1" stopColor={material.face[1]} />
          </radialGradient>
          <linearGradient id={id('gloss')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={id('sweep')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <clipPath id={id('clip')}>
            <path d={frame} />
          </clipPath>
        </defs>
        {level === 7 && (
          <path className="ms-rays" d={star(16, 50, 22, -90)} fill={`url(#${id('metal')})`} />
        )}
        <path
          d={frame}
          fill={`url(#${id('metal')})`}
          stroke={`url(#${id('edge')})`}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d={face} fill={`url(#${id('face')})`} stroke={material.metal[2]} strokeWidth="1.6" />
        <path
          d={inner}
          fill="none"
          stroke={material.metal[0]}
          strokeOpacity={level >= 3 ? 0.5 : 0.28}
          strokeWidth="0.9"
          strokeDasharray={level >= 3 ? '1.4 2.6' : undefined}
        />
        {level >= 5 &&
          [0, 1, 2].map((index) => (
            <circle
              key={index}
              cx={41 + index * 9}
              cy={showRibbon ? 17.5 : 19.5}
              r="1.5"
              fill={material.ink}
              opacity={0.85}
            />
          ))}
        <Icon
          x={50 - iconSize / 2}
          y={iconY}
          size={iconSize}
          color={material.ink}
          strokeWidth={2.1}
          aria-hidden="true"
        />
        <g clipPath={`url(#${id('clip')})`}>
          <ellipse cx="44" cy="22" rx="40" ry="20" fill={`url(#${id('gloss')})`} />
          {level >= 4 && !locked && (
            <rect
              className="ms-sweep"
              x="-40"
              y="-10"
              width="26"
              height="120"
              fill={`url(#${id('sweep')})`}
              transform="skewX(-18)"
            />
          )}
        </g>
        {showRibbon && (
          <g className="ms-ribbon">
            <path
              d="M10 69 L90 69 L85 77 L90 85 L10 85 L15 77 Z"
              fill={material.metal[2]}
              stroke={material.metal[0]}
              strokeOpacity="0.7"
              strokeWidth="1"
              strokeLinejoin="round"
            />
            <path d="M18 71 L82 71 L82 83 L18 83 Z" fill={`url(#${id('metal')})`} opacity="0.92" />
            <text
              x="50"
              y="80.6"
              textAnchor="middle"
              fontSize="10"
              fontWeight="800"
              letterSpacing="0.6"
              fill={material.face[1]}
            >
              {compact(threshold!)}
            </text>
          </g>
        )}
        {locked && (
          <g className="ms-lock">
            <circle cx="78" cy="22" r="11" fill="#0d0e12" stroke="#fff" strokeOpacity="0.3" />
            <Lock x={71.5} y={15.5} size={13} color="#fff" strokeWidth={2.4} aria-hidden="true" />
          </g>
        )}
      </svg>
    </span>
  );
}

/* ---------- detail card ---------- */

function useBadgeText() {
  const { t, tp } = useI18n();
  return {
    title: (category: MilestoneCategory, tier: number) =>
      t(categoryMeta[category].name) + ' ' + roman[tier - 1],
    material: (tier: number) =>
      t('ms.tier', { tier, material: t(('ms.material' + tier) as MessageKey) }),
    desc: (category: MilestoneCategory, count: number) => tp(categoryMeta[category].desc, count),
  };
}

function Progress({
  value,
  from,
  to,
  label,
}: {
  value: number;
  from: number;
  to: number;
  label: string;
}) {
  const percent = Math.max(0, Math.min(100, ((value - from) / Math.max(1, to - from)) * 100));
  return (
    <div
      className="ms-progress"
      role="progressbar"
      aria-valuemin={from}
      aria-valuemax={to}
      aria-valuenow={Math.min(value, to)}
      aria-label={label}
    >
      <span style={{ width: Math.max(3, percent) + '%' }} />
    </div>
  );
}

function BadgeDetails({
  track,
  tier,
  base,
  showLink,
}: {
  track: MilestoneTrack;
  tier: number;
  base: string;
  showLink: boolean;
}) {
  const { t, f } = useI18n();
  const text = useBadgeText();
  const thresholds = milestoneThresholds[track.category];
  const threshold = thresholds[tier - 1]!;
  const earned = track.unlocked.find((badge) => badge.tier === tier);
  const previous = tier > 1 ? thresholds[tier - 2]! : 0;
  const nextThreshold = earned ? (thresholds[tier] ?? null) : threshold;
  const nextFrom = earned ? threshold : previous;
  return (
    <div className={'ms-detail tier-' + tier + (earned ? '' : ' is-locked')}>
      <MilestoneBadge
        category={track.category}
        tier={tier}
        threshold={threshold}
        size={112}
        ribbon
        locked={!earned}
      />
      <div className="ms-detail-text">
        <span className={'ms-material tier-' + tier}>{text.material(tier)}</span>
        <strong className="ms-detail-title">{text.title(track.category, tier)}</strong>
        <span className="ms-detail-desc">{text.desc(track.category, threshold)}</span>
        {track.planned ? (
          <span className="ms-detail-meta">
            <Sparkles size={13} aria-hidden="true" /> {t('ms.plannedText')}
          </span>
        ) : earned ? (
          <span className="ms-detail-meta">
            <CalendarCheck size={13} aria-hidden="true" />{' '}
            {t('ms.unlockedOn', { date: f.date(earned.unlockedAt) ?? '' })}
          </span>
        ) : (
          <span className="ms-detail-meta">
            <Lock size={13} aria-hidden="true" /> {t('ms.locked')}
          </span>
        )}
        <p className="ms-detail-about">{t(categoryMeta[track.category].about)}</p>
        {!track.planned &&
          (nextThreshold === null ? (
            <p className="ms-detail-next is-max">
              <Trophy size={13} aria-hidden="true" /> {t('ms.maxed')}
            </p>
          ) : (
            <div className="ms-detail-next">
              <span>
                {earned ? t('ms.nextTier') : text.desc(track.category, nextThreshold)}
                <em>
                  {f.number(Math.min(track.value, nextThreshold))} / {f.number(nextThreshold)}
                </em>
              </span>
              <Progress
                value={track.value}
                from={nextFrom}
                to={nextThreshold}
                label={text.desc(track.category, nextThreshold)}
              />
            </div>
          ))}
        {showLink && (
          <Link href={base + '/milestones'} className="section-link ms-detail-link">
            {t('ms.viewAll')}
          </Link>
        )}
      </div>
    </div>
  );
}

/** Badge button whose explanation opens beside it on hover, focus or tap. */
function BadgeButton({
  track,
  tier,
  size,
  base,
  showLink = false,
  side = 'right',
  className,
}: {
  track: MilestoneTrack;
  tier: number;
  size: number;
  base: string;
  showLink?: boolean;
  side?: 'right' | 'bottom' | 'top';
  className?: string;
}) {
  const text = useBadgeText();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  // Closed by moving the mouse away: focus must not jump back to this trigger, or the card of
  // the badge the mouse moved to sees "focus outside" and closes again right away.
  const hoverClosed = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // On narrow screens there is no room beside the badge: the card opens below and shifts
  // sideways into the viewport instead of running off its left edge.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 640px)');
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const placement = side === 'right' && narrow ? 'bottom' : side;
  const earned = track.unlocked.some((badge) => badge.tier === tier);
  const threshold = milestoneThresholds[track.category][tier - 1]!;
  const later = (value: boolean, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      hoverClosed.current = !value;
      setOpen(value);
    }, delay);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        // Escape, outside clicks and taps keep the usual focus return for keyboard users.
        hoverClosed.current = false;
        setOpen(value);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={'ms-trigger' + (className ? ' ' + className : '')}
          aria-label={
            text.title(track.category, tier) + ' – ' + text.desc(track.category, threshold)
          }
          onPointerEnter={(event) => event.pointerType === 'mouse' && later(true, 90)}
          onPointerLeave={(event) => event.pointerType === 'mouse' && later(false, 180)}
          onClick={(event) => {
            // A hover already opened it: a click should keep it open rather than toggle it shut.
            if (open && event.detail > 0 && window.matchMedia('(hover: hover)').matches)
              event.preventDefault();
          }}
        >
          <MilestoneBadge
            category={track.category}
            tier={tier}
            threshold={threshold}
            size={size}
            locked={!earned}
          />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          side={placement}
          align="center"
          sideOffset={12}
          collisionPadding={12}
          className={'ms-card tier-' + tier}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            if (hoverClosed.current) event.preventDefault();
            hoverClosed.current = false;
          }}
          onPointerEnter={() => window.clearTimeout(timer.current)}
          onPointerLeave={(event) => event.pointerType === 'mouse' && later(false, 180)}
        >
          <BadgeDetails track={track} tier={tier} base={base} showLink={showLink} />
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

/** Badges next to the profile name: the owner's pinned choice, otherwise the latest badge. */
export function ProfileBadges({ profile }: { profile: PublicProfile }) {
  const query = useMilestones(profile.username, profile.access.stats);
  const data = query.data;
  if (!data?.featured.length) return null;
  return (
    <span className="profile-badges">
      {data.featured.map((badge) => {
        const track = data.tracks.find((item) => item.category === badge.category);
        return track ? (
          <BadgeButton
            key={badge.category + badge.tier}
            track={track}
            tier={badge.tier}
            size={data.featured.length > 1 ? 36 : 38}
            base={'/u/' + profile.username}
            showLink
            className="profile-badge"
          />
        ) : null;
      })}
    </span>
  );
}

/* ---------- own choice of profile badges ---------- */

/** Best earned tier of a track; tiers are ordered from bronze upwards. */
const bestOf = (track: MilestoneTrack | undefined) => track?.unlocked.at(-1);

/**
 * Owner only: keep the automatic latest badge or pin up to three categories in a chosen order.
 * A pinned category always shows its best tier, so a new tier replaces the old one by itself.
 */
function FeaturedEditor({ summary, base }: { summary: MilestoneSummary; base: string }) {
  const { t } = useI18n();
  const text = useBadgeText();
  const actions = useActions();
  const saved = summary.pinned ? summary.featured.map((badge) => badge.category) : [];
  const [editing, setEditing] = useState(false);
  const [manual, setManual] = useState(summary.pinned);
  const [draft, setDraft] = useState<MilestoneCategory[]>(saved);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const max = MILESTONE_FEATURED_MAX;
  const chosen = manual ? draft : [];
  const dirty =
    chosen.length !== saved.length || chosen.some((category, index) => category !== saved[index]);
  const trackOf = (category: MilestoneCategory) =>
    summary.tracks.find((track) => track.category === category);
  const choices = summary.tracks.filter((track) => !track.planned);

  const start = () => {
    setManual(summary.pinned);
    setDraft(saved);
    setStatus(null);
    setEditing(true);
  };
  const chooseManual = () => {
    setManual(true);
    if (!draft.length && summary.current) setDraft([summary.current.category]);
  };
  const toggle = (category: MilestoneCategory) =>
    setDraft((list) =>
      list.includes(category)
        ? list.filter((item) => item !== category)
        : list.length < max
          ? [...list, category]
          : list,
    );
  const move = (index: number, delta: number) =>
    setDraft((list) => {
      const target = index + delta;
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  const save = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await actions.featureMilestones(chosen);
      setEditing(false);
      setStatus({ ok: true, text: t('ms.saved') });
    } catch (error) {
      setStatus({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  if (!editing)
    return (
      <section className="panel ms-showcase" aria-labelledby="ms-showcase-title">
        <div className="ms-showcase-head">
          <div>
            <h3 id="ms-showcase-title">{t('ms.showcase')}</h3>
            <p>{summary.pinned ? t('ms.pinnedText') : t('ms.autoText')}</p>
          </div>
          <button type="button" className="button button-secondary" onClick={start}>
            <Pin size={15} aria-hidden="true" /> {t('ms.customize')}
          </button>
        </div>
        <div className="ms-showcase-row">
          <ul>
            {summary.featured.map((badge) => {
              const track = trackOf(badge.category);
              return track ? (
                <li key={badge.category + badge.tier}>
                  <BadgeButton
                    track={track}
                    tier={badge.tier}
                    size={52}
                    base={base}
                    side="bottom"
                  />
                </li>
              ) : null;
            })}
          </ul>
          {!summary.pinned && <span className="chip">{t('ms.autoTag')}</span>}
          {status && (
            <span className={status.ok ? 'form-success' : 'form-error'} role="status">
              {status.text}
            </span>
          )}
        </div>
      </section>
    );

  return (
    <section className="panel ms-showcase is-editing" aria-labelledby="ms-showcase-title">
      <div className="ms-showcase-head">
        <div>
          <h3 id="ms-showcase-title">{t('ms.showcase')}</h3>
          <p>{t('ms.showcaseText', { max })}</p>
        </div>
      </div>
      <div className="segmented ms-mode" role="group" aria-label={t('ms.showcase')}>
        <button type="button" aria-pressed={!manual} onClick={() => setManual(false)}>
          {t('ms.modeAuto')}
        </button>
        <button type="button" aria-pressed={manual} onClick={chooseManual}>
          {t('ms.modeManual')}
        </button>
      </div>
      {manual ? (
        <>
          <ol className="ms-slots">
            {Array.from({ length: max }, (_, index) => {
              const category = draft[index];
              const label = t('ms.slot', { n: index + 1 });
              const best = category && bestOf(trackOf(category));
              if (!category || !best)
                return (
                  <li key={'empty' + index} className="ms-slot is-empty" aria-label={label}>
                    <span className="ms-slot-no">{index + 1}</span>
                    <span className="ms-slot-ghost" aria-hidden="true" />
                    <span className="ms-slot-empty">{t('ms.slotEmpty')}</span>
                  </li>
                );
              const name = t(categoryMeta[category].name);
              return (
                <li
                  key={category}
                  className={'ms-slot tier-' + best.tier}
                  aria-label={label + ': ' + name}
                >
                  <span className="ms-slot-no">{index + 1}</span>
                  <MilestoneBadge
                    category={category}
                    tier={best.tier}
                    threshold={best.threshold}
                    size={64}
                    ribbon
                  />
                  <span className="ms-slot-text">
                    <strong>{name}</strong>
                    <span className={'ms-material tier-' + best.tier}>
                      {text.material(best.tier)}
                    </span>
                  </span>
                  <span className="ms-slot-actions">
                    <button
                      type="button"
                      className="icon-button small"
                      aria-label={t('ms.moveEarlier') + ': ' + name}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-button small"
                      aria-label={t('ms.unpin') + ': ' + name}
                      onClick={() => toggle(category)}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-button small"
                      aria-label={t('ms.moveLater') + ': ' + name}
                      disabled={index === draft.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="caption" aria-live="polite">
            {draft.length >= max ? t('ms.full', { max }) : t('ms.pickHint')}
          </p>
          <ul className="ms-pick">
            {choices.map((track) => {
              const meta = categoryMeta[track.category];
              const best = bestOf(track);
              const slot = draft.indexOf(track.category);
              const selected = slot >= 0;
              const name = t(meta.name);
              return (
                <li key={track.category}>
                  <button
                    type="button"
                    className={
                      'ms-pick-cat' + (selected ? ' is-selected' : '') + (best ? '' : ' is-locked')
                    }
                    aria-pressed={selected}
                    disabled={!best || (!selected && draft.length >= max)}
                    onClick={() => toggle(track.category)}
                  >
                    <span className="ms-pick-badge">
                      <MilestoneBadge
                        category={track.category}
                        tier={best?.tier ?? 1}
                        size={48}
                        locked={!best}
                      />
                      {selected && (
                        <span className="ms-pick-slot" aria-hidden="true">
                          {slot + 1}
                        </span>
                      )}
                    </span>
                    <span className="ms-pick-text">
                      <strong>{name}</strong>
                      <span>
                        {best
                          ? text.title(track.category, best.tier) +
                            ' · ' +
                            text.desc(track.category, best.threshold)
                          : t('ms.locked')}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="ms-auto-preview">
          {summary.current && (
            <MilestoneBadge
              category={summary.current.category}
              tier={summary.current.tier}
              threshold={summary.current.threshold}
              size={64}
              ribbon
              label={text.title(summary.current.category, summary.current.tier)}
            />
          )}
          <p>{t('ms.autoText')}</p>
        </div>
      )}
      {status && !status.ok && (
        <p className="form-error" role="alert">
          {status.text}
        </p>
      )}
      <div className="button-row end">
        <button
          type="button"
          className="button button-ghost"
          disabled={busy}
          onClick={() => setEditing(false)}
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={busy || !dirty}
          onClick={() => void save()}
        >
          {busy ? t('common.saving') : t('common.save')}
        </button>
      </div>
    </section>
  );
}

/* ---------- milestones tab ---------- */

function TrackCard({ track, base }: { track: MilestoneTrack; base: string }) {
  const { t, tp, f } = useI18n();
  const meta = categoryMeta[track.category];
  const thresholds = milestoneThresholds[track.category];
  const reached = track.unlocked.length;
  const from = reached ? thresholds[reached - 1]! : 0;
  // The connector into the next tier shows the share already reached.
  const share =
    track.next === null ? 0 : Math.max(0, Math.min(1, (track.value - from) / (track.next - from)));
  return (
    <section
      className={'ms-track panel' + (track.planned ? ' is-planned' : '')}
      aria-labelledby={'ms-' + track.category}
    >
      <header className="ms-track-head">
        <span className={'ms-track-icon tier-' + Math.max(1, reached)} aria-hidden="true">
          <meta.icon size={18} />
        </span>
        <div>
          <h3 id={'ms-' + track.category}>
            {t(meta.name)}
            {track.planned && <span className="chip chip-soft">{t('ms.plannedTag')}</span>}
          </h3>
          <p>{track.planned ? t('ms.plannedText') : t(meta.about)}</p>
        </div>
        {!track.planned && (
          <span className="ms-track-count">
            <strong>{reached}</strong>/{thresholds.length}
          </span>
        )}
      </header>
      <ol className="ms-tiers">
        {thresholds.map((threshold, index) => {
          const tier = index + 1;
          const earned = tier <= reached;
          const fill = earned ? 1 : tier === reached + 1 ? share : 0;
          return (
            <li
              key={tier}
              className={'tier-' + tier + (earned ? ' is-earned' : '')}
              style={{ '--fill': fill } as CSSProperties}
            >
              <span className="ms-node">
                <BadgeButton track={track} tier={tier} size={60} base={base} side="top" />
              </span>
              <span className="ms-tier-label">{compact(threshold)}</span>
            </li>
          );
        })}
      </ol>
      {!track.planned && (
        <div className="ms-track-foot">
          <span>{tp(meta.desc, track.value)}</span>
          {track.next === null ? (
            <span className="ms-maxed">
              <Trophy size={13} aria-hidden="true" /> {t('ms.maxed')}
            </span>
          ) : (
            <span className="muted">
              {t('ms.toGo', { count: f.number(track.next - track.value) })}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

export function MilestonesTab({ profile }: { profile: PublicProfile }) {
  const { t, f } = useI18n();
  const text = useBadgeText();
  const query = useMilestones(profile.username);
  const base = '/u/' + profile.username;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  const summary = query.data;
  const current = summary.current;
  const currentTrack = current && summary.tracks.find((item) => item.category === current.category);
  const recent = summary.tracks
    .flatMap((track) => track.unlocked.map((badge) => ({ badge, track })))
    .sort(
      (a, b) => b.badge.unlockedAt.localeCompare(a.badge.unlockedAt) || b.badge.tier - a.badge.tier,
    )
    .slice(1, 7);
  return (
    <div className="ms-page">
      {current && currentTrack ? (
        <section className={'ms-hero tier-' + current.tier} aria-labelledby="ms-hero-title">
          <div className="ms-hero-glow" aria-hidden="true" />
          <div className="ms-hero-badge">
            <MilestoneBadge
              category={current.category}
              tier={current.tier}
              threshold={current.threshold}
              size={156}
              ribbon
              label={text.title(current.category, current.tier)}
            />
          </div>
          <div className="ms-hero-text">
            <span className="ms-eyebrow">{t('ms.current')}</span>
            <h2 id="ms-hero-title">{text.title(current.category, current.tier)}</h2>
            <p className="ms-hero-desc">
              {text.desc(current.category, current.threshold)}
              <span className={'ms-material tier-' + current.tier}>
                {text.material(current.tier)}
              </span>
            </p>
            <p className="ms-hero-date">
              <CalendarCheck size={14} aria-hidden="true" />
              {t('ms.unlockedOn', { date: f.date(current.unlockedAt) ?? '' })}
            </p>
            <div className="ms-overall">
              <span>{t('ms.earned', { count: summary.earned, total: summary.total })}</span>
              <Progress
                value={summary.earned}
                from={0}
                to={summary.total}
                label={t('ms.earned', { count: summary.earned, total: summary.total })}
              />
            </div>
          </div>
          {recent.length > 0 && (
            <div className="ms-recent">
              <h3>{t('ms.recent')}</h3>
              <ul>
                {recent.map(({ badge, track }) => (
                  <li key={badge.category + badge.tier}>
                    <RecentBadge badge={badge} track={track} base={base} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : (
        <EmptyState icon={Trophy} title={t('ms.noneTitle')}>
          <p>{profile.isSelf ? t('ms.noneSelf') : t('ms.noneOther')}</p>
        </EmptyState>
      )}
      <AuraPanel profile={profile} />
      {profile.isSelf && summary.earned > 0 && <FeaturedEditor summary={summary} base={base} />}
      <div className="ms-tracks">
        {summary.tracks.map((track) => (
          <TrackCard key={track.category} track={track} base={base} />
        ))}
      </div>
      <p className="caption">{t('ms.footnote')}</p>
    </div>
  );
}
function RecentBadge({
  badge,
  track,
  base,
}: {
  badge: Badge;
  track: MilestoneTrack;
  base: string;
}) {
  return <BadgeButton track={track} tier={badge.tier} size={46} base={base} side="bottom" />;
}

/** Overview panel: the latest badges with their explanation on hover. */
export function MilestonePreview({ profile }: { profile: PublicProfile }) {
  const { t } = useI18n();
  const query = useMilestones(profile.username);
  const base = '/u/' + profile.username;
  if (!query.data || !query.data.earned) return null;
  const latest = query.data.tracks
    .flatMap((track) => track.unlocked.map((badge) => ({ badge, track })))
    .sort(
      (a, b) => b.badge.unlockedAt.localeCompare(a.badge.unlockedAt) || b.badge.tier - a.badge.tier,
    )
    .slice(0, 8);
  return (
    <section className="panel" aria-labelledby="ms-preview-title">
      <div className="panel-head">
        <h2 id="ms-preview-title">
          {t('ms.title')}{' '}
          <span className="count">
            {query.data.earned}/{query.data.total}
          </span>
        </h2>
        <Link href={base + '/milestones'} className="section-link">
          {t('common.showAll')}
        </Link>
      </div>
      <ul className="ms-preview">
        {latest.map(({ badge, track }) => (
          <li key={badge.category + badge.tier}>
            <RecentBadge badge={badge} track={track} base={base} />
          </li>
        ))}
      </ul>
    </section>
  );
}
