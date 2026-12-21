'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarCheck,
  CalendarClock,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Image as ImageIcon,
  Link2,
  Share2,
  Trash2,
  Tv,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type {
  SharedYearReview,
  SharedYearTitle,
  YearReview,
  YearShareStatus,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { tmdbImage } from '../../../lib/format';
import { useI18n } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';
import { useSession } from '../../shell/providers';
import { Avatar, PosterImage } from '../../shared/media/media';
import { EmptyState, ErrorState } from '../../shared/feedback/states';
import { useToast } from '../../shared/feedback/toast';
import { mediaHref } from '../../../lib/links';

const hours = (minutes: number) => {
  const value = minutes / 60;
  return value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
};

/* ───────────── image card (drawn locally, nothing is uploaded) ───────────── */

type CardText = {
  kicker: string;
  year: string;
  hours: string;
  hoursUnit: string;
  stats: { label: string; value: string }[];
  shows: { title: string; label: string }[];
  movies: { title: string; label: string }[];
  showsTitle: string;
  moviesTitle: string;
  genre: string | null;
  months: number[];
  monthLabels: string[];
  footer: string;
  partial: string | null;
};

const W = 1080;
const H = 1350;

function ellipsis(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text;
  let value = text;
  while (value.length > 1 && ctx.measureText(value + '…').width > width) value = value.slice(0, -1);
  return value.trimEnd() + '…';
}

/**
 * Portrait share card (1080×1350) in the profile accent. Text only on purpose: posters come
 * from another origin and would taint the canvas, and the card should stay readable anywhere.
 */
function drawCard(canvas: HTMLCanvasElement, text: CardText, accent: string, font: string) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#12111c');
  bg.addColorStop(1, '#07070c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // Soft accent glows.
  for (const [x, y, r, alpha] of [
    [W * 0.92, H * 0.06, 620, 0.55],
    [W * 0.02, H * 0.78, 520, 0.28],
  ] as const) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, accent);
    glow.addColorStop(1, 'transparent');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.globalAlpha = 1;
  const pad = 84;
  const white = '#ffffff';
  const soft = 'rgba(255,255,255,0.68)';
  const faint = 'rgba(255,255,255,0.14)';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = soft;
  ctx.font = `600 30px ${font}`;
  ctx.fillText(text.kicker.toUpperCase(), pad, 128);
  ctx.fillStyle = white;
  ctx.font = `800 150px ${font}`;
  ctx.fillText(text.year, pad - 6, 270);
  if (text.partial) {
    ctx.fillStyle = soft;
    ctx.font = `500 28px ${font}`;
    ctx.fillText(text.partial, pad, 318);
  }

  // Hero number.
  ctx.fillStyle = accent;
  ctx.font = `800 200px ${font}`;
  ctx.fillText(text.hours, pad - 8, 530);
  const heroWidth = ctx.measureText(text.hours).width;
  ctx.fillStyle = white;
  ctx.font = `700 46px ${font}`;
  ctx.fillText(
    ellipsis(ctx, text.hoursUnit, W - pad * 2 - heroWidth - 24),
    pad + heroWidth + 20,
    528,
  );

  // Stats row.
  const columns = text.stats.length;
  const colWidth = (W - pad * 2) / columns;
  text.stats.forEach((stat, index) => {
    const x = pad + index * colWidth;
    ctx.fillStyle = white;
    ctx.font = `800 64px ${font}`;
    ctx.fillText(stat.value, x, 650);
    ctx.fillStyle = soft;
    ctx.font = `500 28px ${font}`;
    ctx.fillText(ellipsis(ctx, stat.label, colWidth - 16), x, 692);
  });
  ctx.fillStyle = faint;
  ctx.fillRect(pad, 736, W - pad * 2, 2);

  // Top titles in two columns.
  const half = (W - pad * 2 - 48) / 2;
  const lists: [string, { title: string; label: string }[], number][] = [
    [text.showsTitle, text.shows, pad],
    [text.moviesTitle, text.movies, pad + half + 48],
  ];
  const active = lists.filter(([, items]) => items.length);
  active.forEach(([title, items], column) => {
    const x = active.length === 1 ? pad : lists[column]![2];
    const width = active.length === 1 ? W - pad * 2 : half;
    ctx.fillStyle = soft;
    ctx.font = `700 26px ${font}`;
    ctx.fillText(title.toUpperCase(), x, 800);
    items.slice(0, 3).forEach((item, index) => {
      const y = 868 + index * 82;
      ctx.fillStyle = accent;
      ctx.font = `800 40px ${font}`;
      ctx.fillText(String(index + 1), x, y);
      ctx.fillStyle = white;
      ctx.font = `700 36px ${font}`;
      ctx.fillText(ellipsis(ctx, item.title, width - 52), x + 48, y);
      ctx.fillStyle = soft;
      ctx.font = `500 24px ${font}`;
      ctx.fillText(ellipsis(ctx, item.label, width - 52), x + 48, y + 32);
    });
  });

  // Month bars.
  const chartTop = 1112;
  const chartHeight = 92;
  const max = Math.max(1, ...text.months);
  const gap = 12;
  const barWidth = (W - pad * 2 - gap * 11) / 12;
  text.months.forEach((value, index) => {
    const x = pad + index * (barWidth + gap);
    const height = Math.max(6, (value / max) * chartHeight);
    ctx.fillStyle = value === max && value > 0 ? accent : 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.roundRect(x, chartTop + chartHeight - height, barWidth, height, 6);
    ctx.fill();
    ctx.fillStyle = soft;
    ctx.font = `500 20px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(text.monthLabels[index] ?? '', x + barWidth / 2, chartTop + chartHeight + 30);
    ctx.textAlign = 'left';
  });

  // Footer.
  ctx.fillStyle = faint;
  ctx.fillRect(pad, H - 104, W - pad * 2, 2);
  ctx.fillStyle = white;
  ctx.font = `700 28px ${font}`;
  ctx.fillText(ellipsis(ctx, text.footer, W - pad * 2 - 260), pad, H - 52);
  if (text.genre) {
    ctx.fillStyle = soft;
    ctx.font = `500 26px ${font}`;
    ctx.textAlign = 'right';
    ctx.fillText(ellipsis(ctx, text.genre, 420), W - pad, H - 52);
    ctx.textAlign = 'left';
  }
}

function ImageShare({ data }: { data: YearReview }) {
  const { t, tp, f, locale } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const monthName = useMemo(
    () => new Intl.DateTimeFormat(intlLocales[locale], { month: 'narrow', timeZone: 'UTC' }),
    [locale],
  );
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const styles = getComputedStyle(document.documentElement);
    const accent = styles.getPropertyValue('--accent').trim() || '#8b5cf6';
    const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
    const text: CardText = {
      kicker: 'TaleShelf · ' + t('year.nav'),
      year: String(data.year),
      hours: f.number(hours(data.totals.minutes), 1),
      hoursUnit: tp('year.hoursUnit', hours(data.totals.minutes)),
      stats: [
        { label: t('year.movies'), value: f.number(data.totals.movies) },
        { label: t('year.shows'), value: f.number(data.totals.shows) },
        { label: t('year.episodes'), value: f.number(data.totals.episodes) },
        { label: t('year.activeDays'), value: f.number(data.totals.activeDays) },
      ],
      showsTitle: t('share.cardShows'),
      moviesTitle: t('share.cardMovies'),
      shows: data.topShows.map((item) => ({
        title: item.media.title,
        label: tp('year.episodeCount', item.views),
      })),
      movies: data.topMovies.map((item) => ({
        title: item.media.title,
        label: tp('year.views', item.views),
      })),
      genre: data.genres[0] ? t('share.cardGenre', { genre: data.genres[0].name }) : null,
      months: data.months.map((month) => month.minutes),
      monthLabels: data.months.map((month) =>
        monthName.format(new Date(Date.UTC(2024, month.month - 1, 1))),
      ),
      footer: session.user ? '@' + session.user.username : 'TaleShelf',
      partial: data.partial ? t('share.cardPartial') : null,
    };
    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (cancelled) return;
      drawCard(element, text, accent, font);
      element.toBlob((result) => {
        if (cancelled || !result) return;
        setBlob(result);
        setPreview((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(result);
        });
      }, 'image/png');
    });
    return () => {
      cancelled = true;
    };
  }, [data, t, tp, f, monthName, session.user]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const name = 'taleshelf-' + data.year + '.png';
  const file = blob ? new File([blob], name, { type: 'image/png' }) : null;
  const canShareFile =
    !!file && typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [file] });
  return (
    <section className="share-block" aria-labelledby="share-image-title">
      <h3 id="share-image-title">
        <ImageIcon size={16} aria-hidden="true" /> {t('share.imageTitle')}
      </h3>
      <p className="muted small">{t('share.imageText')}</p>
      <canvas ref={canvas} hidden />
      <div className="share-preview">
        {preview ? (
          <img src={preview} alt={t('share.imageAlt', { year: data.year })} />
        ) : (
          <div className="skeleton share-preview-skeleton" />
        )}
      </div>
      <div className="button-row">
        {preview && (
          <Button asChild variant="secondary">
            <a href={preview} download={name}>
              <Download size={15} /> {t('share.download')}
            </a>
          </Button>
        )}
        {canShareFile && (
          <Button
            onClick={() =>
              void navigator
                .share({ files: [file], title: t('share.shareTitle', { year: data.year }) })
                .catch((failure: unknown) => {
                  if ((failure as Error)?.name !== 'AbortError') toast(t('share.failed'), 'error');
                })
            }
          >
            <Share2 size={15} /> {t('share.shareImage')}
          </Button>
        )}
      </div>
    </section>
  );
}

/* ───────────── revocable public link ───────────── */

function LinkShare({ year }: { year: number }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const key = ['year-share', session.user?.id, year];
  const query = useQuery({
    queryKey: key,
    enabled: !!session.user,
    queryFn: () => api<YearShareStatus>('/year-review/share?year=' + year),
  });
  const url =
    query.data?.token && typeof window !== 'undefined'
      ? window.location.origin + '/year/shared/' + query.data.token
      : null;
  const run = async (work: () => Promise<YearShareStatus | void>, message: string) => {
    setBusy(true);
    try {
      const result = await work();
      client.setQueryData(key, result ?? { year, token: null, createdAt: null });
      toast(message);
      setConfirm(false);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(t('share.copied'));
    } catch {
      /* Clipboard denied: the field stays selectable. */
    }
  };
  return (
    <section className="share-block" aria-labelledby="share-link-title">
      <h3 id="share-link-title">
        <Link2 size={16} aria-hidden="true" /> {t('share.linkTitle')}
      </h3>
      <p className="muted small">{t('share.linkText')}</p>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-line" />
      ) : url ? (
        <>
          <div className="feed-url">
            <input
              type="text"
              readOnly
              value={url}
              aria-label={t('share.linkLabel')}
              onFocus={(event) => event.target.select()}
            />
            <Button variant="secondary" size="sm" onClick={() => void copy(url)}>
              <Copy size={14} /> {t('share.copy')}
            </Button>
          </div>
          <p className="caption">
            {t('share.since', { date: f.date(query.data.createdAt?.slice(0, 10)) ?? '' })}
          </p>
          <div className="button-row">
            {typeof navigator !== 'undefined' && 'share' in navigator && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  void navigator
                    .share({ url, title: t('share.shareTitle', { year }) })
                    .catch(() => undefined)
                }
              >
                <Share2 size={14} /> {t('share.shareLink')}
              </Button>
            )}
            <Button asChild variant="secondary" size="sm">
              <a href={url} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> {t('share.open')}
              </a>
            </Button>
            {confirm ? (
              <>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api<void>(
                          '/year-review/share?year=' + year,
                          { method: 'DELETE' },
                          session.csrfToken,
                        ),
                      t('share.revoked'),
                    )
                  }
                >
                  {t('share.revokeConfirm')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setConfirm(false)}>
                  {t('common.cancel')}
                </Button>
              </>
            ) : (
              <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>
                <Trash2 size={14} /> {t('share.revoke')}
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <ul className="share-rules caption">
            <li>{t('share.ruleShown')}</li>
            <li>{t('share.ruleHidden')}</li>
            <li>{t('share.ruleRevoke')}</li>
          </ul>
          <div className="button-row">
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    api<YearShareStatus>(
                      '/year-review/share',
                      { method: 'POST', body: JSON.stringify({ year }) },
                      session.csrfToken,
                    ),
                  t('share.created'),
                )
              }
            >
              <Link2 size={15} /> {t('share.create')}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

/** "Share" on the own year in review: image card or revocable link. */
export function YearShareButton({ data }: { data: YearReview }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="story-button year-share-open" onClick={() => setOpen(true)}>
        <Share2 size={15} /> {t('share.button')}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('share.title', { year: data.year })}
        closeLabel={t('common.close')}
      >
        {open && (
          <div className="share-dialog">
            <ImageShare data={data} />
            <LinkShare year={data.year} />
          </div>
        )}
      </Dialog>
    </>
  );
}

/* ───────────── public page behind a share link ───────────── */

function SharedTitles({ items, kind }: { items: SharedYearTitle[]; kind: 'TV' | 'MOVIE' }) {
  const { tp, f } = useI18n();
  return (
    <ol className="year-titles">
      {items.map((item, index) => (
        <li key={item.media.id}>
          <span className="year-rank">{index + 1}</span>
          <Link href={mediaHref(item.media)} className="year-title">
            <span className="year-title-poster">
              <PosterImage
                path={item.media.posterPath}
                title={item.media.title}
                type={item.media.type}
                size="w154"
              />
            </span>
            <span className="year-title-text">
              <strong>{item.media.title}</strong>
              <span>
                {kind === 'TV' ? tp('year.episodeCount', item.views) : tp('year.views', item.views)}
                {item.minutes > 0 ? ' · ' + f.runtime(item.minutes) : ''}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

export function SharedYearPage({ token }: { token: string }) {
  const { t, tp, f, locale } = useI18n();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['year-shared', token],
    retry: false,
    queryFn: () => api<SharedYearReview>('/year-review/shared/' + encodeURIComponent(token)),
  });
  const monthName = useMemo(
    () => new Intl.DateTimeFormat(intlLocales[locale], { month: 'short', timeZone: 'UTC' }),
    [locale],
  );
  // Outside December the owner's year in review (and its link) is closed, not gone.
  const closed = query.error instanceof ApiError && query.error.status === 403;
  if (query.error)
    return (
      <div className="container page">
        <EmptyState
          icon={closed ? CalendarClock : Link2}
          title={closed ? t('year.closedTitle') : t('share.goneTitle')}
        >
          <p>{closed ? t('year.sharedClosed') : t('share.goneText')}</p>
          <Button asChild>
            <Link href="/">{t('share.toTaleShelf')}</Link>
          </Button>
        </EmptyState>
      </div>
    );
  const data = query.data;
  if (!data)
    return (
      <div className="container page year-page">
        <div className="skeleton year-skeleton" />
      </div>
    );
  const { totals, owner } = data;
  const empty = totals.movieViews + totals.episodeViews === 0;
  const maxMonth = Math.max(1, ...data.months.map((m) => m.minutes));
  const busiest = data.months.reduce((best, m) => (m.minutes > best.minutes ? m : best));
  const maxGenre = Math.max(1, ...data.genres.map((g) => g.minutes));
  const backdrop = tmdbImage(
    data.topShows[0]?.media.backdropPath ?? data.topMovies[0]?.media.backdropPath ?? null,
    'w1280',
  );
  return (
    <div className="container page year-page shared-year">
      <header className="year-hero">
        {backdrop && <img className="year-hero-art" src={backdrop} alt="" />}
        <div className="year-hero-body">
          <p className="year-kicker">{t('share.sharedKicker')}</p>
          <h1>{t('share.sharedTitle', { name: owner.displayName, year: data.year })}</h1>
          <Link href={'/u/' + owner.username} className="shared-owner">
            <Avatar name={owner.displayName} src={owner.avatarUrl} size="sm" />
            <span>@{owner.username}</span>
          </Link>
          {data.partial && <p className="year-partial">{t('share.sharedPartial')}</p>}
        </div>
        {!empty && (
          <div className="year-hero-stat">
            <span className="year-hero-label">{t('year.watchtime')}</span>
            <strong>{f.number(hours(totals.minutes), 1)}</strong>
            <span className="year-hero-unit">{tp('year.hoursUnit', hours(totals.minutes))}</span>
          </div>
        )}
      </header>
      {empty ? (
        <EmptyState icon={CalendarCheck} title={t('share.sharedEmpty')} />
      ) : (
        <>
          <dl className="year-stats">
            <div>
              <dt>
                <Clapperboard size={15} aria-hidden="true" /> {t('year.movies')}
              </dt>
              <dd>{f.number(totals.movies)}</dd>
              <span>{tp('year.views', totals.movieViews)}</span>
            </div>
            <div>
              <dt>
                <Tv size={15} aria-hidden="true" /> {t('year.shows')}
              </dt>
              <dd>{f.number(totals.shows)}</dd>
              <span>{tp('year.episodeCount', totals.episodes)}</span>
            </div>
            <div>
              <dt>
                <CalendarCheck size={15} aria-hidden="true" /> {t('year.activeDays')}
              </dt>
              <dd>{f.number(totals.activeDays)}</dd>
            </div>
            <div>
              <dt>
                <Flame size={15} aria-hidden="true" /> {t('year.streak')}
              </dt>
              <dd>{f.number(totals.longestStreak)}</dd>
              <span>{tp('year.daysUnit', totals.longestStreak)}</span>
            </div>
          </dl>
          <section className="panel year-months" aria-labelledby="shared-months-title">
            <div className="panel-head">
              <h2 id="shared-months-title">{t('share.sharedMonths')}</h2>
            </div>
            <ol className="year-bars">
              {data.months.map((month) => (
                <li key={month.month} className={month.month === busiest.month ? 'is-top' : ''}>
                  <span className="year-bar">
                    <span style={{ height: (month.minutes / maxMonth) * 100 + '%' }} />
                  </span>
                  <span className="year-bar-label">
                    {monthName.format(new Date(Date.UTC(2024, month.month - 1, 1)))}
                  </span>
                  <span className="sr-only">{f.runtime(month.minutes) ?? '0'}</span>
                </li>
              ))}
            </ol>
          </section>
          <div
            className={
              'year-grid' + (data.topShows.length && data.topMovies.length ? '' : ' is-single')
            }
          >
            {data.topShows.length > 0 && (
              <section className="panel" aria-labelledby="shared-shows-title">
                <div className="panel-head">
                  <h2 id="shared-shows-title">{t('share.cardShows')}</h2>
                </div>
                <SharedTitles items={data.topShows} kind="TV" />
              </section>
            )}
            {data.topMovies.length > 0 && (
              <section className="panel" aria-labelledby="shared-movies-title">
                <div className="panel-head">
                  <h2 id="shared-movies-title">{t('share.cardMovies')}</h2>
                </div>
                <SharedTitles items={data.topMovies} kind="MOVIE" />
              </section>
            )}
          </div>
          {data.genres.length > 0 && (
            <section className="panel year-genres" aria-labelledby="shared-genres-title">
              <div className="panel-head">
                <h2 id="shared-genres-title">{t('share.sharedGenres')}</h2>
              </div>
              <ul>
                {data.genres.map((genre, index) => (
                  <li key={genre.name} style={{ '--rank': index } as CSSProperties}>
                    <span className="year-genre-name">{genre.name}</span>
                    <span className="year-hbar">
                      <span style={{ width: (genre.minutes / maxGenre) * 100 + '%' }} />
                    </span>
                    <span className="year-hbar-value">{f.runtime(genre.minutes) ?? '–'}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {/* Guests get the regular sign-up section of the app below. */}
      {session.user && (
        <aside className="panel shared-cta">
          <p>
            <strong>{t('share.ctaTitle')}</strong> {t('share.ctaText')}
          </p>
          <Button asChild>
            <Link href="/year">{t('share.ctaOwn')}</Link>
          </Button>
        </aside>
      )}
      <p className="caption year-note">{t('share.sharedNote')}</p>
    </div>
  );
}
