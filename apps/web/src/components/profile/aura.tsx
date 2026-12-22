'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { ArrowRight, ChevronDown, Trophy } from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import {
  AURA_LEVELS,
  auraSources,
  type AuraPart,
  type AuraSummary,
  type PublicProfile,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';

/* ---------- data ---------- */

export function useAura(username: string, enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['user-aura', username, session.user?.id ?? null],
    enabled,
    staleTime: 60_000,
    // A profile the viewer may not open answers 404; the Aura then simply stays hidden.
    retry: false,
    queryFn: () => api<AuraSummary>('/users/' + username + '/aura'),
  });
}

export const auraLevelName = (level: number): MessageKey => ('aura.level' + level) as MessageKey;

/* ---------- artwork ---------- */

/**
 * Aura mark: a core with rings that grow with the level (one ring, two rings, then an outer
 * broken halo). Colours come from the `aura-l*` class of the nearest ancestor or the mark itself.
 */
export function AuraMark({ level, size = 18 }: { level: number; size?: number }) {
  const id = useId().replace(/:/g, '');
  const paint = `url(#aura-${id})`;
  return (
    <svg
      className={'aura-mark aura-l' + level}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={'aura-' + id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--aura-a)' }} />
          <stop offset="0.55" style={{ stopColor: 'var(--aura-c, var(--aura-a))' }} />
          <stop offset="1" style={{ stopColor: 'var(--aura-b)' }} />
        </linearGradient>
      </defs>
      {level >= 6 && (
        <circle
          cx="12"
          cy="12"
          r="10.9"
          fill="none"
          stroke={paint}
          strokeWidth="1.1"
          strokeDasharray="3.4 2.3"
          strokeLinecap="round"
          opacity="0.55"
        />
      )}
      {level >= 3 && (
        <circle
          cx="12"
          cy="12"
          r={level >= 6 ? 8.2 : 9.6}
          fill="none"
          stroke={paint}
          strokeWidth="1.3"
          opacity="0.45"
        />
      )}
      <circle
        cx="12"
        cy="12"
        r={level >= 3 ? (level >= 6 ? 5.6 : 6.4) : 7.6}
        fill="none"
        stroke={paint}
        strokeWidth="1.6"
        opacity={level === 0 ? 0.45 : 0.8}
      />
      <circle cx="12" cy="12" r={level >= 3 ? 3 : 3.4} fill={paint} />
    </svg>
  );
}

/** Ring meter: the arc shows the way from the current level to the next one. */
function AuraRing({ summary, size = 148 }: { summary: AuraSummary; size?: number }) {
  const { t, f } = useI18n();
  const id = useId().replace(/:/g, '');
  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  const share =
    summary.next === null
      ? 1
      : Math.max(0, Math.min(1, (summary.points - summary.floor) / (summary.next - summary.floor)));
  return (
    <div
      className={'aura-ring' + (size < 120 ? ' is-small' : '')}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 148 148" width={size} height={size} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={'aura-ring-' + id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--aura-a)' }} />
            <stop offset="0.55" style={{ stopColor: 'var(--aura-c, var(--aura-a))' }} />
            <stop offset="1" style={{ stopColor: 'var(--aura-b)' }} />
          </linearGradient>
        </defs>
        <circle className="aura-ring-halo" cx="74" cy="74" r="70" />
        <circle className="aura-ring-track" cx="74" cy="74" r={radius} />
        <circle
          className="aura-ring-arc"
          cx="74"
          cy="74"
          r={radius}
          stroke={`url(#aura-ring-${id})`}
          strokeDasharray={`${Math.max(0.001, share) * circumference} ${circumference}`}
          transform="rotate(-90 74 74)"
        />
      </svg>
      <span className="aura-ring-value">
        <strong>{f.number(summary.points)}</strong>
        <small>{t('aura.unit')}</small>
      </span>
    </div>
  );
}

/* ---------- breakdown ---------- */

function AuraNext({ summary }: { summary: AuraSummary }) {
  const { t, f } = useI18n();
  return summary.next === null ? (
    <span>{t('aura.maxed')}</span>
  ) : (
    <span>
      {t('aura.toNext', {
        count: f.number(summary.next - summary.points),
        name: t(auraLevelName(summary.level + 1)),
      })}
    </span>
  );
}

function AuraRow({ part, compact }: { part: AuraPart; compact?: boolean }) {
  const { t, f } = useI18n();
  const { points, cap } = auraSources[part.source];
  const capped = cap !== null && part.count > cap;
  return (
    <li className={part.points ? undefined : 'is-empty'}>
      <span className="aura-row-label">
        <strong>{t(('aura.src.' + part.source) as MessageKey)}</strong>
        {!compact && <span>{t(('aura.about.' + part.source) as MessageKey)}</span>}
      </span>
      {!compact && (
        <span className="aura-row-times">
          {t('aura.times', { count: f.number(part.count), points: f.number(points) })}
          {cap !== null && (
            <em className={capped ? 'is-capped' : undefined}>
              {capped
                ? t('aura.capReached', { cap: f.number(cap) })
                : t('aura.cap', { cap: f.number(cap) })}
            </em>
          )}
        </span>
      )}
      <span className="aura-row-points">{f.number(part.points)}</span>
    </li>
  );
}

function AuraGroups({ summary }: { summary: AuraSummary }) {
  const { t, f } = useI18n();
  return (
    <div className="aura-groups">
      {(['create', 'resonance'] as const).map((group) => {
        const parts = summary.parts.filter((part) => auraSources[part.source].group === group);
        const total = parts.reduce((sum, part) => sum + part.points, 0);
        const key = group === 'create' ? 'aura.groupCreate' : 'aura.groupResonance';
        return (
          <section key={group} className="aura-group" aria-labelledby={'aura-group-' + group}>
            <header>
              <h3 id={'aura-group-' + group}>{t(key)}</h3>
              <span className="aura-group-total">{f.number(total)}</span>
              <p>{t(group === 'create' ? 'aura.groupCreateHint' : 'aura.groupResonanceHint')}</p>
            </header>
            <ul className="aura-rows">
              {parts.map((part) => (
                <AuraRow key={part.source} part={part} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function AuraLadder({ level }: { level: number }) {
  const { t, f } = useI18n();
  return (
    <ol className="aura-ladder" aria-label={t('aura.ladder')}>
      {AURA_LEVELS.map((floor, index) => (
        <li
          key={floor}
          className={
            'aura-l' +
            index +
            (index <= level ? ' is-reached' : '') +
            (index === level ? ' is-current' : '')
          }
          aria-current={index === level ? 'step' : undefined}
        >
          <AuraMark level={index} size={22} />
          <span>{t(auraLevelName(index))}</span>
          <small>{t('aura.from', { points: f.number(floor) })}</small>
        </li>
      ))}
    </ol>
  );
}

/**
 * Aura section on the milestones tab: a compact head (ring, level, next step) that stays short,
 * so the milestones follow right below. Ladder and breakdown open on demand, and right away when
 * the page is opened at `#aura` (link from the profile card).
 */
export function AuraPanel({ profile }: { profile: PublicProfile }) {
  const { t, f } = useI18n();
  const query = useAura(profile.username);
  const summary = query.data;
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  useEffect(() => {
    const sync = () => {
      if (window.location.hash === '#aura') setOpen(true);
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  if (!summary) return null;
  return (
    <section
      id="aura"
      className={'panel aura-panel aura-l' + summary.level + (open ? ' is-open' : '')}
      aria-labelledby="aura-title"
    >
      <div className="aura-panel-top">
        <AuraRing summary={summary} size={92} />
        <div className="aura-panel-text">
          <span className="aura-eyebrow">
            {t('aura.title')} · {t('aura.levelNumber', { level: summary.level + 1 })}
          </span>
          <h2 id="aura-title">{t(auraLevelName(summary.level))}</h2>
          <div className="aura-panel-facts">
            <span className="aura-next">
              <AuraMark level={Math.min(7, summary.level + 1)} size={16} />
              <AuraNext summary={summary} />
            </span>
            {summary.rank !== null && (
              <Link href="/rankings?category=aura" className="aura-rank">
                <Trophy size={14} aria-hidden="true" />
                {t('aura.rank', { rank: f.number(summary.rank) })}
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
        <button
          type="button"
          className="aura-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((value) => !value)}
        >
          {t(open ? 'aura.hideDetails' : 'aura.showDetails')}
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      <div id={bodyId} className="aura-panel-body" hidden={!open}>
        <p className="aura-lead">{summary.points ? t('aura.lead') : t('aura.empty')}</p>
        <AuraLadder level={summary.level} />
        <AuraGroups summary={summary} />
        <p className="caption">{t('aura.note')}</p>
      </div>
    </section>
  );
}

/** Aura next to the follower counts; a click opens the short breakdown. */
export function ProfileAura({ profile }: { profile: PublicProfile }) {
  const { t, f } = useI18n();
  const query = useAura(profile.username);
  const summary = query.data;
  if (!summary || (!summary.points && !profile.isSelf)) return null;
  const top = [...summary.parts]
    .filter((part) => part.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 5);
  const share =
    summary.next === null
      ? 1
      : (summary.points - summary.floor) / Math.max(1, summary.next - summary.floor);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={'profile-aura aura-l' + summary.level}
          aria-label={t('aura.trigger', {
            points: f.number(summary.points),
            name: t(auraLevelName(summary.level)),
          })}
        >
          <AuraMark level={summary.level} size={17} />
          <strong>{f.number(summary.points)}</strong> {t('aura.unit')}
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={10}
          collisionPadding={12}
          className={'aura-card aura-l' + summary.level}
        >
          <div className="aura-card-head">
            <AuraMark level={summary.level} size={40} />
            <div>
              <strong>
                {f.number(summary.points)} {t('aura.unit')}
              </strong>
              <span>
                {t(auraLevelName(summary.level))} ·{' '}
                {t('aura.levelNumber', { level: summary.level + 1 })}
              </span>
            </div>
          </div>
          <div className="aura-card-progress">
            <span className="aura-bar" aria-hidden="true">
              <span style={{ width: Math.max(3, Math.min(100, share * 100)) + '%' }} />
            </span>
            <small>
              <AuraNext summary={summary} />
            </small>
          </div>
          {top.length > 0 ? (
            <ul className="aura-rows is-compact">
              {top.map((part) => (
                <AuraRow key={part.source} part={part} compact />
              ))}
            </ul>
          ) : (
            <p className="aura-card-empty">{t('aura.empty')}</p>
          )}
          <div className="aura-card-foot">
            {summary.rank !== null && (
              <Link href="/rankings?category=aura" className="aura-rank">
                <Trophy size={13} aria-hidden="true" />
                {t('aura.rank', { rank: f.number(summary.rank) })}
              </Link>
            )}
            {profile.access.stats && (
              <Link href={'/u/' + profile.username + '/milestones#aura'} className="section-link">
                {t('aura.more')} <ArrowRight size={13} aria-hidden="true" />
              </Link>
            )}
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
