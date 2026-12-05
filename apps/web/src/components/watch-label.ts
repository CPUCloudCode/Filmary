import type { WatchEntry } from '@filmary/contracts';
import { episodeCode } from '../lib/format';
import type { Translate, TranslatePlural } from '../i18n/core';

/** Human label for a (possibly grouped) viewing: "S1 · Episode 5–7", "Marked as completed …". */
export function watchLabel(entry: WatchEntry, t: Translate, tp: TranslatePlural) {
  if (entry.range) {
    const { first, last, count } = entry.range;
    if (entry.backfill) return t('diary.completedSeries') + ' · ' + tp('common.episodes', count);
    const span =
      first.season === last.season
        ? 'S' + first.season + ' · ' + t('diary.range', { from: first.number, to: last.number })
        : t('diary.rangeAcross', {
            from: episodeCode(first.season, first.number),
            to: episodeCode(last.season, last.number),
          });
    return span + ' · ' + tp('common.episodes', count);
  }
  if (entry.episode)
    return (
      episodeCode(entry.episode.season, entry.episode.number) +
      (entry.episode.title ? ' · ' + entry.episode.title : '')
    );
  return entry.backfill ? t('diary.completedMovie') : t('common.movie');
}
