'use client';
import { useQuery } from '@tanstack/react-query';
import { Select } from '@taleshelf/ui';
import type { MediaDetail, TrackingState } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';

/** "Season 3" or "Specials"; null when a watch night is about the whole title. */
export function useSeasonLabel() {
  const { t } = useI18n();
  return (season: number | null) =>
    season === null
      ? null
      : season === 0
        ? t('season.specials')
        : t('season.label', { number: season });
}

/** Title of a watch night in one line: "Dark · Season 2". */
export function usePartyTitle() {
  const label = useSeasonLabel();
  return (title: string, season: number | null) =>
    [title, label(season)].filter(Boolean).join(' · ');
}

const WHOLE = 'all';

/**
 * What the watch night is about: the whole series or one of its seasons. The season the host
 * would watch next is marked. Nothing to choose for films and series with a single season.
 */
export function SeasonField({
  mediaId,
  value,
  onChange,
}: {
  mediaId: string;
  value: number | null;
  onChange: (season: number | null) => void;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const label = useSeasonLabel();
  const detail = useQuery({
    queryKey: ['media', mediaId],
    queryFn: () => api<MediaDetail>('/catalog/' + mediaId),
    staleTime: 5 * 60_000,
  });
  const show = detail.data?.type === 'TV';
  const tracking = useQuery({
    queryKey: ['tracking', mediaId, session.user?.id],
    enabled: show,
    queryFn: () => api<TrackingState>('/tracking/' + mediaId),
  });
  const numbers = [...new Set(detail.data?.seasons.map((season) => season.number))].sort(
    // Specials come last.
    (a, b) => (a || Infinity) - (b || Infinity),
  );
  if (value !== null && !numbers.includes(value)) numbers.push(value);
  if (value === null && (!show || numbers.length < 2)) return null;
  const next = tracking.data?.progress.watched ? tracking.data.nextEpisode?.season : undefined;
  return (
    <div className="field">
      <label className="field-label" htmlFor="party-season">
        {t('party.season')}
      </label>
      <Select
        id="party-season"
        label={t('party.season')}
        value={value === null ? WHOLE : String(value)}
        onValueChange={(chosen) => onChange(chosen === WHOLE ? null : Number(chosen))}
        options={[
          { value: WHOLE, label: t('party.seasonWhole') },
          ...numbers.map((number) => ({
            value: String(number),
            label:
              number === next ? t('party.seasonNext', { season: label(number)! }) : label(number)!,
          })),
        ]}
      />
    </div>
  );
}
