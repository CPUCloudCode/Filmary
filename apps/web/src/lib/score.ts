'use client';
import { useMemo } from 'react';
import {
  scoreFromScale,
  scoreScaleOf,
  scoreSteps,
  scoreToScale,
  type ScoreFormat,
} from '@taleshelf/contracts';
import { useSession } from '../components/shell/providers';
import { useI18n } from '../i18n';
import { intlLocales } from '../i18n/core';

export const scoreFormats: ScoreFormat[] = [
  'POINT_100',
  'POINT_10_DECIMAL',
  'POINT_10',
  'POINT_5_DECIMAL',
  'POINT_5',
];
export function isStars(format: ScoreFormat) {
  return format === 'POINT_5' || format === 'POINT_5_DECIMAL';
}
/**
 * Personal scores are stored on 1–100 and shown on the viewer's chosen scale. Community values
 * (TMDB, Taleshelf means) stay in percent so everyone compares the same number.
 */
export function useScore() {
  const { session } = useSession();
  const { locale } = useI18n();
  const format: ScoreFormat = session.user?.scoreFormat ?? 'POINT_100';
  return useMemo(() => {
    const { max, step } = scoreScaleOf(format);
    const intl = intlLocales[locale];
    const decimals = step < 1 ? 1 : 0;
    const number = (value: number, digits: number) =>
      value.toLocaleString(intl, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return {
      format,
      max,
      step,
      stars: isStars(format),
      steps: scoreSteps(format),
      /** A stored 1–100 score on the personal scale ("8.5", "4 ★"). */
      show(score: number | null | undefined) {
        if (score === null || score === undefined) return '–';
        const value = scoreToScale(score, format);
        return number(value, decimals) + (isStars(format) ? ' ★' : '');
      },
      /** Averages keep one decimal on every scale. */
      mean(score: number | null | undefined) {
        if (score === null || score === undefined) return '–';
        const value = (score / 100) * max;
        return number(value, 1);
      },
      value(score: number) {
        return scoreToScale(score, format);
      },
      label(value: number) {
        return number(value, decimals);
      },
      toStored(value: number) {
        return scoreFromScale(value, format);
      },
      /** Short suffix such as "/ 10". */
      suffix: '/ ' + max,
    };
  }, [format, locale]);
}
