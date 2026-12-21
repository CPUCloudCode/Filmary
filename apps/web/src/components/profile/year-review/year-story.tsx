'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { YearReview, YearReviewTitle } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { episodeCode, tmdbImage } from '../../../lib/format';
import { useScore } from '../../../lib/score';
import { useI18n } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';
import { useSession } from '../../shell/providers';
import { PosterImage } from '../../shared/media/media';
import { useYearReviewWindow } from '../../../lib/hooks';

/** Seen state is a per-browser convenience only; the story stays available on /year. */
const seenKey = (year: number) => 'taleshelf:year-story:' + year;
export function storySeen(year: number) {
  try {
    return localStorage.getItem(seenKey(year)) === 'seen';
  } catch {
    return false;
  }
}
function markSeen(year: number) {
  try {
    localStorage.setItem(seenKey(year), 'seen');
  } catch {
    /* Storage blocked: the promo simply shows again. */
  }
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    const change = () => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return reduced;
}
/** Eased count from 0 to `target` after `delay` ms; instant with reduced motion. */
function useCountUp(target: number, delay = 250, duration = 1500) {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (reduced) {
      setValue(target);
      return;
    }
    let frame = 0;
    const timer = setTimeout(() => {
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        setValue(target * (1 - Math.pow(1 - progress, 3)));
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [target, delay, duration, reduced]);
  return value;
}
function Count({
  value,
  digits = 0,
  delay,
  duration,
}: {
  value: number;
  digits?: number;
  delay?: number;
  duration?: number;
}) {
  const { f } = useI18n();
  const current = useCountUp(value, delay, duration);
  return <>{f.number(digits ? current : Math.round(current), digits)}</>;
}
const delay = (ms: number) => ({ '--delay': ms + 'ms' }) as CSSProperties;

type Slide = { id: string; tone: number; duration: number; render: () => React.ReactNode };

function TitleRows({ items, scores }: { items: YearReviewTitle[]; scores: boolean }) {
  const { tp, f } = useI18n();
  const score = useScore();
  return (
    <ol className="story-rows">
      {items.map((item, index) => (
        <li key={item.media.id} className="story-in-right" style={delay(350 + index * 220)}>
          <span className="story-rank">{index + 1}</span>
          <span className="story-row-poster">
            <PosterImage
              path={item.media.posterPath}
              title={item.media.title}
              type={item.media.type}
              size="w154"
            />
          </span>
          <span className="story-row-text">
            <strong>{item.media.title}</strong>
            <span>
              {item.media.type === 'TV'
                ? tp('year.episodeCount', item.views)
                : tp('year.views', item.views)}
              {item.minutes > 0 ? ' · ' + f.runtime(item.minutes) : ''}
            </span>
          </span>
          {scores && item.rating !== null && (
            <span className="story-score">{score.show(item.rating)}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function useSlides(data: YearReview, onReplay: () => void, onClose: () => void): Slide[] {
  const { t, tp, f, locale } = useI18n();
  return useMemo(() => {
    const intl = intlLocales[locale];
    const month = (n: number) =>
      new Intl.DateTimeFormat(intl, { month: 'long', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2024, n - 1, 1)),
      );
    const monthShort = (n: number) =>
      new Intl.DateTimeFormat(intl, { month: 'narrow', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2024, n - 1, 1)),
      );
    // 2024-01-01 was a Monday: ISO weekday n is January n of that year.
    const weekday = (n: number) =>
      new Intl.DateTimeFormat(intl, { weekday: 'long', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2024, 0, n)),
      );
    const { totals, books } = data;
    const hasViewings = totals.movieViews + totals.episodeViews > 0;
    const featuredBooks = books.top.length
      ? books.top.slice(0, 3)
      : books.longest
        ? [books.longest]
        : [];
    const hours = totals.minutes / 60;
    const titles = [...data.topShows, ...data.topMovies];
    // A full wall even for a small year: repeat the own posters up to twelve tiles.
    const own = titles.filter((item) => item.media.posterPath);
    const posters = own.length
      ? Array.from({ length: 12 }, (_, index) => own[index % own.length]!)
      : [];
    const busiest = data.months.reduce((best, m) => (m.minutes > best.minutes ? m : best));
    const maxMonth = Math.max(1, busiest.minutes);
    const favoriteDay = data.weekdays.reduce((best, d) => (d.minutes > best.minutes ? d : best));
    const slides: Slide[] = [];

    slides.push({
      id: 'intro',
      tone: 0,
      duration: 5500,
      render: () => (
        <div className="story-intro">
          <div className="story-poster-wall" aria-hidden="true">
            {posters.map((item, index) => (
              <span key={index} style={delay(index * 90)}>
                <PosterImage
                  path={item.media.posterPath}
                  title={item.media.title}
                  type={item.media.type}
                  size="w185"
                />
              </span>
            ))}
          </div>
          <p className="story-kicker story-fade" style={delay(100)}>
            {t('story.introKicker')}
          </p>
          <h2 className="story-year" aria-label={String(data.year)}>
            {String(data.year)
              .split('')
              .map((digit, index) => (
                <span key={index} style={delay(250 + index * 140)} aria-hidden="true">
                  {digit}
                </span>
              ))}
          </h2>
          <p className="story-lead story-fade" style={delay(1000)}>
            {t(books.finished > 0 ? 'yb.storyIntro' : 'story.introText')}
          </p>
          {data.partial && (
            <p className="story-note story-fade" style={delay(1400)}>
              {t('story.partial')}
            </p>
          )}
        </div>
      ),
    });

    if (totals.minutes > 0)
      slides.push({
        id: 'time',
        tone: 1,
        duration: 6000,
        render: () => {
          const change =
            data.previous && data.previous.minutes > 0
              ? (totals.minutes - data.previous.minutes) / data.previous.minutes
              : null;
          return (
            <div className="story-center">
              <p className="story-kicker story-fade">{t('story.timeKicker')}</p>
              <p className="story-giant">
                <Count
                  value={hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)}
                  digits={hours < 10 ? 1 : 0}
                />
              </p>
              <p className="story-unit story-fade" style={delay(600)}>
                {tp('story.timeUnit', Math.round(hours))}
              </p>
              {totals.minutes >= 1440 && (
                <p className="story-lead story-fade" style={delay(1700)}>
                  {t('story.timeDays', { value: f.number(totals.minutes / 1440, 1) })}
                </p>
              )}
              {change !== null && (
                <p className="story-chip story-pop" style={delay(2300)}>
                  {t(change >= 0 ? 'story.timeMore' : 'story.timeLess', {
                    value: f.percent(Math.abs(change)),
                    year: data.year - 1,
                  })}
                </p>
              )}
            </div>
          );
        },
      });

    if (hasViewings)
      slides.push({
        id: 'counts',
        tone: 2,
        duration: 6000,
        render: () => (
          <div className="story-center">
            <p className="story-kicker story-fade">{t('story.countKicker')}</p>
            <ul className="story-counts">
              {[
                { value: totals.movies, key: 'story.films' as const },
                { value: totals.shows, key: 'story.shows' as const },
                { value: totals.episodes, key: 'story.episodes' as const },
              ]
                .filter((item) => item.value > 0)
                .map((item, index) => (
                  <li key={item.key} className="story-in-up" style={delay(250 + index * 450)}>
                    <strong>
                      <Count value={item.value} delay={250 + index * 450} />
                    </strong>
                    <span>{tp(item.key, item.value)}</span>
                  </li>
                ))}
            </ul>
            <p className="story-lead story-fade" style={delay(1900)}>
              {tp('story.countText', totals.activeDays)}
            </p>
          </div>
        ),
      });

    if (busiest.minutes > 0)
      slides.push({
        id: 'months',
        tone: 3,
        duration: 6500,
        render: () => (
          <div className="story-center">
            <p className="story-kicker story-fade">{t('story.monthKicker')}</p>
            <ol className="story-months" aria-hidden="true">
              {data.months.map((m, index) => (
                <li key={m.month} className={m.month === busiest.month ? 'is-top' : ''}>
                  <span
                    className="story-month-bar"
                    style={
                      {
                        '--h': Math.max(3, (m.minutes / maxMonth) * 100) + '%',
                        '--delay': 200 + index * 90 + 'ms',
                      } as CSSProperties
                    }
                  />
                  <span>{monthShort(m.month)}</span>
                </li>
              ))}
            </ol>
            <h2 className="story-title story-fade" style={delay(1600)}>
              {t('story.monthTitle', { month: month(busiest.month) })}
            </h2>
            <p className="story-lead story-fade" style={delay(2100)}>
              {t('story.monthText', { time: f.runtime(busiest.minutes) ?? '' })}
            </p>
          </div>
        ),
      });

    if (data.busiestDay && data.busiestDay.minutes > 0) {
      const day = data.busiestDay;
      const share = Math.min(1, day.minutes / 1440);
      slides.push({
        id: 'day',
        tone: 4,
        duration: 6000,
        render: () => (
          <div className="story-center">
            <p className="story-kicker story-fade">{t('story.dayKicker')}</p>
            <div
              className="story-ring"
              style={{ '--share': share * 360 + 'deg' } as CSSProperties}
              aria-hidden="true"
            >
              <span>
                <Count value={day.minutes / 60} digits={1} delay={400} />
                <small>h</small>
              </span>
            </div>
            <h2 className="story-title story-fade" style={delay(900)}>
              {f.date(day.date)}
            </h2>
            <p className="story-lead story-fade" style={delay(1300)}>
              {t('story.dayText', { time: f.runtime(day.minutes) ?? '' })} ·{' '}
              {t('story.dayShare', { percent: f.percent(share) })}
            </p>
            <p className="story-chip story-pop" style={delay(2000)}>
              {t('story.weekday', { weekday: weekday(favoriteDay.weekday) })}
            </p>
          </div>
        ),
      });
    }

    if (totals.longestStreak > 1)
      slides.push({
        id: 'streak',
        tone: 5,
        duration: 5500,
        render: () => (
          <div className="story-center">
            <p className="story-kicker story-fade">{t('story.streakKicker')}</p>
            <span className="story-flame" aria-hidden="true">
              <Flame size={64} strokeWidth={1.6} />
            </span>
            <p className="story-giant">
              <Count value={totals.longestStreak} delay={300} duration={1200} />
            </p>
            <p className="story-unit story-fade" style={delay(500)}>
              {tp('story.streakUnit', totals.longestStreak)}
            </p>
            <div className="story-dots" aria-hidden="true">
              {Array.from({ length: Math.min(totals.longestStreak, 28) }, (_, index) => (
                <span key={index} style={delay(400 + index * 45)} />
              ))}
            </div>
            <p className="story-lead story-fade" style={delay(1800)}>
              {t('story.streakText')}
            </p>
          </div>
        ),
      });

    const [genre, ...moreGenres] = data.genres;
    if (genre)
      slides.push({
        id: 'genre',
        tone: 6,
        duration: 6000,
        render: () => (
          <div className="story-center">
            <p className="story-kicker story-fade">{t('story.genreKicker')}</p>
            <h2 className="story-genre">{genre.name}</h2>
            <p className="story-lead story-fade" style={delay(900)}>
              {tp('story.genreText', genre.titles, { time: f.runtime(genre.minutes) ?? '' })}
            </p>
            {moreGenres.length > 0 && (
              <div className="story-more story-fade" style={delay(1500)}>
                <span>{t('story.genreMore')}</span>
                <ul>
                  {moreGenres.slice(0, 3).map((item, index) => (
                    <li key={item.name} className="story-pop" style={delay(1700 + index * 200)}>
                      {item.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ),
      });

    const [topShow] = data.topShows;
    if (topShow) {
      const backdrop = tmdbImage(topShow.media.backdropPath, 'w1280');
      slides.push({
        id: 'show',
        tone: 7,
        duration: 6500,
        render: () => (
          <div className="story-feature">
            {backdrop && <img className="story-kenburns" src={backdrop} alt="" />}
            <div className="story-feature-body">
              <p className="story-kicker story-fade">{t('story.showKicker')}</p>
              <span className="story-feature-poster story-flip" style={delay(300)}>
                <PosterImage
                  path={topShow.media.posterPath}
                  title={topShow.media.title}
                  type="TV"
                  size="w342"
                />
              </span>
              <h2 className="story-title story-fade" style={delay(900)}>
                {topShow.media.title}
              </h2>
              <p className="story-lead story-fade" style={delay(1300)}>
                {tp('year.episodeCount', topShow.views)}
                {topShow.minutes > 0 ? ' · ' + f.runtime(topShow.minutes) : ''}
              </p>
            </div>
          </div>
        ),
      });
    }
    if (data.topShows.length > 1)
      slides.push({
        id: 'shows',
        tone: 2,
        duration: 7500,
        render: () => (
          <div className="story-list">
            <h2 className="story-title story-fade">{t('story.topShows')}</h2>
            <TitleRows items={data.topShows} scores={false} />
          </div>
        ),
      });
    if (data.topMovies.length > 0)
      slides.push({
        id: 'movies',
        tone: 1,
        duration: 7500,
        render: () => (
          <div className="story-list">
            <h2 className="story-title story-fade">{t('story.topMovies')}</h2>
            <TitleRows items={data.topMovies} scores />
          </div>
        ),
      });

    if (data.first && data.last && data.first.media.id !== data.last.media.id) {
      const ends = [
        { label: t('story.first'), value: data.first },
        { label: t('story.last'), value: data.last },
      ];
      slides.push({
        id: 'bookends',
        tone: 3,
        duration: 6000,
        render: () => (
          <div className="story-center">
            <p className="story-kicker story-fade">{t('story.bookendsKicker')}</p>
            <div className="story-bookends">
              {ends.map((end, index) => (
                <div key={end.label} className="story-in-up" style={delay(300 + index * 700)}>
                  <span className="story-bookend-poster">
                    <PosterImage
                      path={end.value.media.posterPath}
                      title={end.value.media.title}
                      type={end.value.media.type}
                      size="w185"
                    />
                  </span>
                  <span className="story-bookend-label">{end.label}</span>
                  <strong>{end.value.media.title}</strong>
                  <span>
                    {end.value.episode
                      ? episodeCode(end.value.episode.season, end.value.episode.number) + ' · '
                      : ''}
                    {f.date(end.value.date)}
                  </span>
                </div>
              ))}
              <span className="story-bookend-line" aria-hidden="true" />
            </div>
          </div>
        ),
      });
    }

    if (books.finished > 0)
      slides.push({
        id: 'reading',
        tone: 3,
        duration: featuredBooks.length ? 8500 : 5500,
        render: () => (
          <div className="story-center">
            <p className="story-kicker story-fade">{t('yb.storyReading')}</p>
            <h2 className="story-title story-fade">{tp('yb.books', books.finished)}</h2>
            {books.pages > 0 && (
              <p className="story-lead story-fade">{tp('yb.pageCount', books.pages)}</p>
            )}
            {featuredBooks.length > 0 && (
              <ul className="story-rows">
                {featuredBooks.map((book, index) => (
                  <li key={book.id} className="story-in-right" style={delay(350 + index * 220)}>
                    <span className="story-row-poster">
                      {book.coverUrl ? (
                        <img src={book.coverUrl} alt="" />
                      ) : (
                        <BookOpen aria-hidden="true" />
                      )}
                    </span>
                    <span className="story-row-text">
                      <strong>{book.title}</strong>
                      <span>{book.authors.slice(0, 2).join(', ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ),
      });

    slides.push({
      id: 'outro',
      tone: 0,
      duration: 0,
      render: () => (
        <div className="story-center story-outro">
          <p className="story-kicker story-fade">{t('story.outroKicker', { year: data.year })}</p>
          <h2 className="story-title story-fade" style={delay(200)}>
            {t(books.finished > 0 ? 'yb.storyOutro' : 'story.outroTitle')}
          </h2>
          <dl className="story-summary story-pop" style={delay(500)}>
            {hasViewings && (
              <>
                <div>
                  <dt>{t('year.watchtime')}</dt>
                  <dd>{f.runtime(totals.minutes) ?? '0'}</dd>
                </div>
                <div>
                  <dt>{t('year.movies')}</dt>
                  <dd>{f.number(totals.movies)}</dd>
                </div>
                <div>
                  <dt>{t('year.episodes')}</dt>
                  <dd>{f.number(totals.episodes)}</dd>
                </div>
                <div>
                  <dt>{t('year.activeDays')}</dt>
                  <dd>{f.number(totals.activeDays)}</dd>
                </div>
              </>
            )}
            {books.finished > 0 && (
              <div>
                <dt>{t('yb.finished')}</dt>
                <dd>{f.number(books.finished)}</dd>
              </div>
            )}
            {books.pages > 0 && (
              <div>
                <dt>{t('yb.pages')}</dt>
                <dd>{f.number(books.pages)}</dd>
              </div>
            )}
            {genre && (
              <div>
                <dt>{t('story.genreKicker')}</dt>
                <dd>{genre.name}</dd>
              </div>
            )}
            {topShow && (
              <div>
                <dt>{t('story.showKicker')}</dt>
                <dd>{topShow.media.title}</dd>
              </div>
            )}
          </dl>
          <p className="story-lead story-fade" style={delay(900)}>
            {t('story.outroText')}
          </p>
          <div className="story-actions story-fade" style={delay(1100)}>
            <button type="button" className="story-button" onClick={onReplay}>
              <RotateCcw size={15} /> {t('story.replay')}
            </button>
            <Link
              href={'/year?year=' + data.year}
              className="story-button is-primary"
              onClick={onClose}
            >
              {t('story.toReview')}
            </Link>
          </div>
        </div>
      ),
    });
    return slides;
  }, [data, f, t, tp, locale, onReplay, onClose]);
}

/** Full-screen, story-style year in review with progress bars, tap and keyboard control. */
export function YearStory({ data, onClose }: { data: YearReview; onClose: () => void }) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const [manualPause, setManualPause] = useState(false);
  const [holding, setHolding] = useState(false);
  const [hidden, setHidden] = useState(false);
  const press = useRef<{ at: number; x: number } | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const replay = useCallback(() => {
    setIndex(0);
    setRun((value) => value + 1);
    setManualPause(false);
  }, []);
  const slides = useSlides(data, replay, onClose);
  const last = slides.length - 1;
  const slide = slides[Math.min(index, last)]!;
  const paused = manualPause || holding || hidden;
  const go = useCallback(
    (delta: number) => setIndex((value) => Math.max(0, Math.min(last, value + delta))),
    [last],
  );

  useEffect(() => {
    if (index === last) markSeen(data.year);
  }, [index, last, data.year]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const visibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener('visibilitychange', visibility);
      previous?.focus?.();
    };
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowRight') go(1);
      else if (event.key === 'ArrowLeft') go(-1);
      else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        setManualPause((value) => !value);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go, onClose]);

  const backdrop = tmdbImage(
    data.topShows[0]?.media.backdropPath ?? data.topMovies[0]?.media.backdropPath ?? null,
    'w780',
  );
  return createPortal(
    <div
      className="story-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('story.label', { year: data.year })}
    >
      {backdrop && <img className="story-backdrop" src={backdrop} alt="" />}
      <button
        type="button"
        className="story-side is-prev"
        onClick={() => go(-1)}
        disabled={index === 0}
        aria-label={t('story.prev')}
      >
        <ChevronLeft size={22} />
      </button>
      <div className={'story-frame tone-' + slide.tone + (paused ? ' is-paused' : '')}>
        <div className="story-bars" aria-hidden="true">
          {slides.map((item, position) => (
            <span key={item.id} className="story-bar">
              <span
                key={run + ':' + index}
                className={
                  'story-bar-fill' +
                  (position < index || (position === index && !item.duration)
                    ? ' is-done'
                    : position === index
                      ? ' is-current'
                      : '')
                }
                style={
                  position === index && item.duration
                    ? ({ '--duration': item.duration + 'ms' } as CSSProperties)
                    : undefined
                }
                onAnimationEnd={position === index ? () => go(1) : undefined}
              />
            </span>
          ))}
        </div>
        <div className="story-top">
          <span className="story-brand">
            TaleShelf <span>{data.year}</span>
          </span>
          <span className="sr-only" aria-live="polite">
            {t('story.slide', { current: index + 1, total: slides.length })}
          </span>
          <button
            type="button"
            className="story-icon"
            onClick={() => setManualPause((value) => !value)}
            aria-label={manualPause ? t('story.play') : t('story.pause')}
            disabled={index === last}
          >
            {manualPause ? <Play size={18} /> : <Pause size={18} />}
          </button>
          <button
            ref={closeButton}
            type="button"
            className="story-icon"
            onClick={onClose}
            aria-label={t('story.close')}
          >
            <X size={20} />
          </button>
        </div>
        <div
          className="story-stage"
          title={t('story.hint')}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest('a, button')) return;
            press.current = { at: performance.now(), x: event.clientX };
            setHolding(true);
          }}
          onPointerUp={(event) => {
            const start = press.current;
            press.current = null;
            setHolding(false);
            if (!start || performance.now() - start.at > 250) return;
            const rect = event.currentTarget.getBoundingClientRect();
            go(event.clientX - rect.left < rect.width * 0.3 ? -1 : 1);
          }}
          onPointerCancel={() => {
            press.current = null;
            setHolding(false);
          }}
          onPointerLeave={() => setHolding(false)}
        >
          <div key={run + ':' + slide.id} className="story-slide">
            {slide.render()}
          </div>
        </div>
      </div>
      <button
        type="button"
        className="story-side is-next"
        onClick={() => go(1)}
        disabled={index === last}
        aria-label={t('story.next')}
      >
        <ChevronRight size={22} />
      </button>
    </div>,
    document.body,
  );
}

/**
 * While the year in review is open (December) the home page announces the story until it was
 * watched to the end or hidden in this browser, with dated viewings or finished books.
 */
export function YearStoryPromo({ onOpen }: { onOpen?: (year: number) => void }) {
  const { t } = useI18n();
  const { session } = useSession();
  const yearWindow = useYearReviewWindow().data;
  const season = yearWindow?.open === true;
  const year = yearWindow?.year ?? 0;
  const [dismissed, setDismissed] = useState(true);
  const [open, setOpen] = useState(false);
  useEffect(() => setDismissed(!year || storySeen(year)), [year]);
  const query = useQuery({
    queryKey: ['year-review', session.user?.id, year],
    enabled: !!session.user && season && !dismissed,
    staleTime: 600000,
    queryFn: () => api<YearReview>('/year-review?year=' + year),
  });
  const data = query.data;
  if (
    !season ||
    dismissed ||
    !data ||
    data.totals.movieViews + data.totals.episodeViews + data.books.finished === 0
  )
    return null;
  const posters = [...data.topShows, ...data.topMovies]
    .filter((item) => item.media.posterPath)
    .slice(0, 5);
  const bookCovers = data.books.top.length
    ? data.books.top
    : data.books.longest
      ? [data.books.longest]
      : [];
  return (
    <section className="story-promo" aria-labelledby="story-promo-title">
      <div className="story-promo-posters" aria-hidden="true">
        {posters.map((item, position) => (
          <span key={item.media.id} style={{ '--i': position } as CSSProperties}>
            <PosterImage
              path={item.media.posterPath}
              title={item.media.title}
              type={item.media.type}
              size="w154"
            />
          </span>
        ))}
        {bookCovers
          .filter((item) => item.coverUrl)
          .slice(0, 5 - posters.length)
          .map((book, index) => (
            <span key={book.id} style={{ '--i': posters.length + index } as CSSProperties}>
              <img src={book.coverUrl!} alt="" />
            </span>
          ))}
      </div>
      <div className="story-promo-body">
        <p className="story-promo-kicker">{t('year.nav')}</p>
        <h2 id="story-promo-title">{t('story.promoKicker', { year })}</h2>
        <p>{t(data.books.finished > 0 ? 'yb.storyPromo' : 'story.promoText')}</p>
        <div className="button-row">
          <button
            type="button"
            className="story-button is-primary"
            onClick={() => (onOpen ? onOpen(year) : setOpen(true))}
          >
            <Play size={15} /> {t('story.promoButton')}
          </button>
          <button
            type="button"
            className="story-button is-ghost"
            onClick={() => {
              markSeen(year);
              setDismissed(true);
            }}
          >
            {t('story.promoDismiss')}
          </button>
        </div>
      </div>
      {open && (
        <YearStory
          data={data}
          onClose={() => {
            setOpen(false);
            setDismissed(storySeen(year));
          }}
        />
      )}
    </section>
  );
}
