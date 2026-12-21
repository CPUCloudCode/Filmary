'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Eye, EyeOff, ShieldAlert } from 'lucide-react';
import { Select } from '@taleshelf/ui';
import {
  episodeCode,
  type EpisodeMark,
  type MediaDetail,
  type SpoilerGate,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useActions } from '../../lib/hooks';
import { tmdbImage } from '../../lib/format';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';

/*
 * Content withheld for spoilers stays withheld until the viewer reveals it on purpose. The
 * choice only lasts for this tab (no storage), so a reload hides it again.
 */
const revealed = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export function useRevealed(key: string): [boolean, () => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => revealed.has(key),
    () => false,
  );
  return [
    value,
    () => {
      revealed.add(key);
      listeners.forEach((listener) => listener());
    },
  ];
}

/** Revealed keys starting with `prefix` (without it), sorted; stable while nothing changes. */
export function useRevealedIds(prefix: string): string[] {
  const joined = useSyncExternalStore(
    subscribe,
    () =>
      [...revealed]
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length))
        .sort()
        .join(','),
    () => '',
  );
  return joined ? joined.split(',') : [];
}

/** "Spoilers up to S02E04" chip for content with an episode requirement. */
export function SpoilerMarkChip({ mark }: { mark: EpisodeMark }) {
  const { t } = useI18n();
  return (
    <span className="flair flair-spoiler spoiler-mark">
      <ShieldAlert size={12} aria-hidden="true" />
      {t('spoiler.until', { code: episodeCode(mark) })}
    </span>
  );
}

/** Placeholder for withheld content: what it presupposes, where the viewer is, reveal. */
export function SpoilerGateNotice({
  gates,
  onReveal,
  busy = false,
  compact = false,
}: {
  gates: SpoilerGate[];
  onReveal?: () => void;
  busy?: boolean;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const first = gates[0];
  if (!first) return null;
  const poster = tmdbImage(first.media.posterPath, 'w92');
  return (
    <div className={'spoiler-wall' + (compact ? ' is-compact' : '')} role="note">
      {poster ? (
        <img className="spoiler-wall-poster" src={poster} alt="" loading="lazy" />
      ) : (
        <span className="spoiler-wall-icon" aria-hidden="true">
          <ShieldAlert size={20} />
        </span>
      )}
      <div className="spoiler-wall-text">
        <strong>
          {gates.length > 1
            ? t('spoiler.gateTitleMany', { count: new Set(gates.map((g) => g.media.id)).size })
            : t('spoiler.gateTitle', { code: episodeCode(first.until), title: first.media.title })}
        </strong>
        <span>
          {!session.user
            ? t('spoiler.guest')
            : gates
                .map(
                  (gate) =>
                    (gates.length > 1 ? gate.media.title + ': ' : '') +
                    (gate.progress
                      ? t('spoiler.progress', { code: episodeCode(gate.progress) })
                      : t('spoiler.progressNone')),
                )
                .join(' ')}
        </span>
        {!compact && <span className="caption">{t('spoiler.gateText')}</span>}
      </div>
      {onReveal && (
        <button
          type="button"
          className="button button-secondary spoiler-wall-reveal"
          disabled={busy}
          onClick={onReveal}
        >
          <Eye size={15} aria-hidden="true" />
          {busy ? t('spoiler.revealing') : t('spoiler.reveal')}
        </button>
      )}
    </div>
  );
}

/** Season + episode of a series that content presupposes; null means no specific episode. */
export function EpisodeMarkPicker({
  mediaId,
  value,
  onChange,
  disabled,
}: {
  mediaId: string;
  value: EpisodeMark | null;
  onChange: (value: EpisodeMark | null) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const detail = useQuery({
    queryKey: ['media', mediaId],
    staleTime: 5 * 60_000,
    queryFn: () => api<MediaDetail>('/catalog/' + mediaId),
  });
  if (detail.data && detail.data.type !== 'TV') return null;
  const seasons = (detail.data?.seasons ?? []).filter((season) => season.number > 0);
  const current = seasons.find((season) => season.number === value?.season);
  const max = current?.episodeCount ?? 9999;
  return (
    <fieldset className="spoiler-mark-picker" disabled={disabled}>
      <legend>{t('spoiler.markLabel')}</legend>
      {detail.isPending ? (
        <span className="caption">{t('spoiler.markLoading')}</span>
      ) : !seasons.length ? (
        <span className="caption">{t('spoiler.markUnavailable')}</span>
      ) : (
        <div className="spoiler-mark-row">
          <Select
            label={t('spoiler.markSeason')}
            value={value ? String(value.season) : ''}
            onValueChange={(next) =>
              onChange(next ? { season: Number(next), episode: value?.episode ?? 1 } : null)
            }
            options={[
              { value: '', label: t('spoiler.markNone') },
              ...seasons.map((season) => ({
                value: String(season.number),
                label: t('spoiler.markSeason') + ' ' + season.number,
              })),
            ]}
          />
          {value && (
            <label className="spoiler-mark-episode">
              <span>{t('spoiler.markEpisode')}</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={max}
                value={value.episode}
                onChange={(event) => {
                  const episode = Math.min(max, Math.max(1, Number(event.target.value) || 1));
                  onChange({ season: value.season, episode });
                }}
              />
            </label>
          )}
          {value && <span className="chip">{episodeCode(value)}</span>}
        </div>
      )}
      <p className="caption">{t('spoiler.markHint')}</p>
    </fieldset>
  );
}

export type CommentSpoiler = { mediaId: string; until: EpisodeMark };

/**
 * A comment's own episode requirement on one of the series its thread is about. Hidden behind a
 * small link until used; `after` is the episode the thread already presupposes (if any).
 */
export function CommentSpoilerField({
  series,
  value,
  onChange,
  disabled,
}: {
  series: { id: string; title: string; after: EpisodeMark | null }[];
  value: CommentSpoiler | null;
  onChange: (value: CommentSpoiler | null) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(value !== null);
  const [mediaId, setMediaId] = useState(value?.mediaId ?? series[0]?.id ?? '');
  const current = series.find((item) => item.id === mediaId) ?? series[0];
  if (!current) return null;
  if (!open)
    return (
      <button
        type="button"
        className="text-button comment-spoiler-toggle"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <ShieldAlert size={14} aria-hidden="true" /> {t('spoiler.commentAdd')}
      </button>
    );
  const tooEarly =
    value && current.after
      ? value.until.season < current.after.season ||
        (value.until.season === current.after.season &&
          value.until.episode <= current.after.episode)
      : false;
  return (
    <div className="comment-spoiler-field">
      {series.length > 1 && (
        <Select
          label={t('spoiler.commentSeries')}
          value={current.id}
          disabled={disabled}
          onValueChange={(next) => {
            setMediaId(next);
            onChange(null);
          }}
          options={series.map((item) => ({ value: item.id, label: item.title }))}
        />
      )}
      <EpisodeMarkPicker
        mediaId={current.id}
        value={value?.mediaId === current.id ? value.until : null}
        disabled={disabled}
        onChange={(until) => onChange(until ? { mediaId: current.id, until } : null)}
      />
      {current.after && (
        <p className={'caption' + (tooEarly ? ' is-error' : '')}>
          {t('spoiler.commentAfter', { code: episodeCode(current.after) })}
        </p>
      )}
      <p className="caption">{t('spoiler.commentHint')}</p>
      <button
        type="button"
        className="text-button"
        disabled={disabled}
        onClick={() => {
          onChange(null);
          setOpen(false);
        }}
      >
        {t('spoiler.commentRemove')}
      </button>
    </div>
  );
}

/** Settings switches for the personal episode shield and the strict spoiler mode. */
export function EpisodeShieldSettings() {
  const { t } = useI18n();
  const { session } = useSession();
  return (
    <section
      className="panel settings-section is-stacked episode-shield-settings"
      aria-labelledby="episode-shield-title"
    >
      <div className="settings-intro">
        <h2 id="episode-shield-title">
          <EyeOff size={18} aria-hidden="true" /> {t('spoiler.shield')}
        </h2>
        <p>{t('spoiler.shieldText')}</p>
      </div>
      <SpoilerSwitch
        field="episodeShield"
        label={t('spoiler.shieldToggle')}
        value={session.user?.episodeShield ?? false}
      />
      <div className="settings-intro">
        <h3>{t('spoiler.strict')}</h3>
        <p>{t('spoiler.strictText')}</p>
      </div>
      <SpoilerSwitch
        field="strictSpoilers"
        label={t('spoiler.strictToggle')}
        value={session.user?.strictSpoilers ?? false}
      />
    </section>
  );
}

function SpoilerSwitch({
  field,
  label,
  value,
}: {
  field: 'episodeShield' | 'strictSpoilers';
  label: string;
  value: boolean;
}) {
  const { error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(value);
  useEffect(() => setEnabled(value), [value]);
  return (
    <label className="switch-row setting-switch">
      <span>{label}</span>
      <input
        role="switch"
        type="checkbox"
        checked={enabled}
        disabled={busy}
        onChange={(event) => {
          const next = event.target.checked;
          setEnabled(next);
          setBusy(true);
          void actions
            .preferences({ [field]: next })
            .catch((failure: unknown) => {
              setEnabled(!next);
              toast(error(failure), 'error');
            })
            .finally(() => setBusy(false));
        }}
      />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}
