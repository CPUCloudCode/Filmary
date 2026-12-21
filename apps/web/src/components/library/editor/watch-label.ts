import type { WatchEntry } from '@taleshelf/contracts';
import { episodeCode } from '../../../lib/format';
import type { Translate, TranslatePlural } from '../../../i18n/core';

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

type DateFormat = {
  date(value: string | null | undefined, compact?: boolean): string | null;
  pattern(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat;
};
/** Viewing date as text: "17. März 2021", "März 2021" or "2021" for inexact dates. */
export function viewingDateText(
  entry: Pick<WatchEntry, 'watchedAt' | 'datePrecision'>,
  f: DateFormat,
) {
  if (entry.datePrecision === 'YEAR') return entry.watchedAt.slice(0, 4);
  if (entry.datePrecision === 'MONTH')
    return f
      .pattern({ month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(entry.watchedAt));
  return f.date(entry.watchedAt) ?? '';
}
