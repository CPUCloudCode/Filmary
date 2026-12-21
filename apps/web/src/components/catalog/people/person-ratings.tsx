'use client';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Flag, Lock, Star } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  PERSON_REVIEW_MAX,
  personCriteriaSets,
  type PersonCriterion,
  type PersonCriteriaSet,
  type PersonRatingStats,
  type PersonReview,
  type Visibility,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { loginHref } from '../../../lib/hooks';
import { scoreTone } from '../../../lib/format';
import { useScore } from '../../../lib/score';
import { useI18n, type MessageKey } from '../../../i18n';
import { Avatar } from '../../shared/media/media';
import { useSession } from '../../shell/providers';
import { ReportDialog } from '../../support/report-dialog';
import { ScoreInput } from '../../library/editor/list-editor';
import { useToast } from '../../shared/feedback/toast';

export function usePersonRatings(personId: number) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['person-ratings', personId, session.user?.id],
    queryFn: () => api<PersonRatingStats>('/people/' + personId + '/ratings'),
  });
}
/** Label key of a criterion; "choices" reads differently for performers and crew. */
export function criterionKey(key: PersonCriterion, set: PersonCriteriaSet, kind: 'c' | 'h') {
  if (key === 'choices')
    return ('pr.' +
      kind +
      '.' +
      (set === 'ACTING' ? 'choicesActing' : 'choicesCrew')) as MessageKey;
  return ('pr.' + kind + '.' + key) as MessageKey;
}

function OwnRating({
  personId,
  name,
  stats,
}: {
  personId: number;
  name: string;
  stats: PersonRatingStats;
}) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const mine = stats.mine;
  const [rating, setRating] = useState<number | null>(mine?.rating ?? null);
  const [criteria, setCriteria] = useState<Partial<Record<PersonCriterion, number>>>(
    mine?.criteria ?? {},
  );
  const [body, setBody] = useState(mine?.body ?? '');
  const [visibility, setVisibility] = useState<Visibility>(mine?.visibility ?? 'PUBLIC');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setRating(mine?.rating ?? null);
    setCriteria(mine?.criteria ?? {});
    setBody(mine?.body ?? '');
    setVisibility(mine?.visibility ?? 'PUBLIC');
  }, [mine]);
  if (!session.user)
    return (
      <div className="pr-card pr-login">
        <p>{t('pr.login', { name })}</p>
        <Button asChild size="sm">
          <Link href={loginHref('/person/' + personId + '?tab=ratings')}>{t('nav.login')}</Link>
        </Button>
      </div>
    );
  const key = ['person-ratings', personId, session.user.id];
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (rating === null) return toast(t('pr.needScore'), 'error');
    setBusy(true);
    try {
      const next = await api<PersonRatingStats>(
        '/people/' + personId + '/rating',
        {
          method: 'PUT',
          body: JSON.stringify({ rating, criteria, body: body.trim(), visibility }),
        },
        session.csrfToken,
      );
      client.setQueryData(key, next);
      toast(t('pr.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api('/people/' + personId + '/rating', { method: 'DELETE' }, session.csrfToken);
      await client.invalidateQueries({ queryKey: ['person-ratings', personId] });
      toast(t('pr.removed'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="pr-card pr-own" onSubmit={(event) => void save(event)}>
      <h3>{t('pr.yours')}</h3>
      {mine?.hidden && <p className="notice">{t('pr.hidden')}</p>}
      <div className="field">
        <label htmlFor="person-score">{t('pr.overall')}</label>
        <ScoreInput id="person-score" value={rating} onChange={setRating} />
      </div>
      <fieldset className="pr-criteria">
        <legend>{t('pr.criteria')}</legend>
        {personCriteriaSets[stats.set].map((criterion) => (
          <div key={criterion} className="pr-criterion">
            <label
              htmlFor={'person-' + criterion}
              title={t(criterionKey(criterion, stats.set, 'h'))}
            >
              {t(criterionKey(criterion, stats.set, 'c'))}
              <span className="caption">{t(criterionKey(criterion, stats.set, 'h'))}</span>
            </label>
            <ScoreInput
              id={'person-' + criterion}
              value={criteria[criterion] ?? null}
              onChange={(value) =>
                setCriteria((current) => {
                  const next = { ...current };
                  if (value === null) delete next[criterion];
                  else next[criterion] = value;
                  return next;
                })
              }
            />
          </div>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="person-review">{t('pr.review')}</label>
        <textarea
          id="person-review"
          rows={4}
          maxLength={PERSON_REVIEW_MAX}
          value={body}
          placeholder={t('pr.reviewPlaceholder', { name })}
          onChange={(event) => setBody(event.target.value)}
        />
        <span className="caption">
          {body.length}/{PERSON_REVIEW_MAX}
        </span>
      </div>
      <div className="field">
        <label htmlFor="person-visibility">{t('pr.visibility')}</label>
        <Select
          id="person-visibility"
          value={visibility}
          onValueChange={(value) => setVisibility(value as Visibility)}
        >
          <option value="PUBLIC">{t('settings.visPublic')}</option>
          <option value="FOLLOWERS">{t('settings.visFollowers')}</option>
          <option value="PRIVATE">{t('settings.visPrivate')}</option>
        </Select>
      </div>
      <p className="caption pr-privacy">
        <Lock size={13} aria-hidden="true" /> {t('pr.privacy')}
      </p>
      <div className="button-row end">
        {mine && (
          <Button type="button" variant="danger" disabled={busy} onClick={() => void remove()}>
            {t('pr.remove')}
          </Button>
        )}
        <Button type="submit" disabled={busy || rating === null}>
          <Star size={15} /> {t('pr.save')}
        </Button>
      </div>
    </form>
  );
}

function Community({ stats }: { stats: PersonRatingStats }) {
  const { t, tp } = useI18n();
  const max = Math.max(1, ...stats.distribution.map((item) => item.count));
  return (
    <section className="pr-card pr-community" aria-labelledby="pr-community-title">
      <h3 id="pr-community-title">{t('pr.community')}</h3>
      {stats.mean === null ? (
        <p className="muted">
          {stats.few ? t('pr.few', { count: stats.threshold }) : t('pr.none')}
        </p>
      ) : (
        <>
          <dl className="pr-tiles">
            <div>
              <dt>{t('pr.mean')}</dt>
              <dd className={'score-' + scoreTone(stats.mean)}>{stats.mean}%</dd>
            </div>
            <div>
              <dt>{t('pr.median')}</dt>
              <dd className={'score-' + scoreTone(stats.median)}>{stats.median}%</dd>
            </div>
            <div>
              <dt>{t('pr.count')}</dt>
              <dd>{stats.count}</dd>
            </div>
          </dl>
          <figure>
            <figcaption>{t('pr.distribution')}</figcaption>
            <div className="mini-bars" role="img" aria-label={t('pr.distribution')}>
              {stats.distribution.map((item) => (
                <span key={item.bucket} data-tip={item.bucket + ': ' + item.count}>
                  <i
                    className={'bar-' + scoreTone(item.bucket)}
                    style={{
                      height: Math.max(item.count ? 6 : 2, (item.count / max) * 100) + '%',
                    }}
                  />
                  <b>{item.bucket}</b>
                </span>
              ))}
            </div>
          </figure>
          {stats.criteria.length > 0 && (
            <figure>
              <figcaption>{t('pr.criteriaMeans')}</figcaption>
              <ul className="pr-criteria-bars">
                {stats.criteria.map((item) => (
                  <li key={item.key} title={tp('ratings.scored', item.count)}>
                    <span>{t(criterionKey(item.key, stats.set, 'c'))}</span>
                    <span className="pr-bar">
                      <span
                        className={'bar-' + scoreTone(item.mean)}
                        style={{ width: item.mean + '%' }}
                      />
                    </span>
                    <strong>{item.mean}%</strong>
                  </li>
                ))}
              </ul>
            </figure>
          )}
        </>
      )}
    </section>
  );
}

function ReviewItem({ review, set }: { review: PersonReview; set: PersonCriteriaSet }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const [reporting, setReporting] = useState(false);
  const edited = review.updatedAt.slice(0, 16) !== review.createdAt.slice(0, 16);
  return (
    <li className="pr-review">
      <div className="pr-review-head">
        <Link href={'/u/' + review.author.username} className="pr-author">
          <Avatar name={review.author.displayName} src={review.author.avatarUrl} size="sm" />
          <span>
            <strong>{review.author.displayName}</strong>
            <span className="muted small">
              @{review.author.username} · {f.date(review.updatedAt.slice(0, 10))}
              {edited ? ' · ' + t('pr.edited') : ''}
            </span>
          </span>
        </Link>
        <span className={'pr-score score-' + scoreTone(review.rating)}>
          <Star size={13} fill="currentColor" aria-hidden="true" /> {score.show(review.rating)}
        </span>
      </div>
      {Object.keys(review.criteria).length > 0 && (
        <ul className="pr-chips">
          {personCriteriaSets[set]
            .filter((key) => review.criteria[key] !== undefined)
            .map((key) => (
              <li key={key}>
                {t(criterionKey(key, set, 'c'))} <strong>{score.show(review.criteria[key])}</strong>
              </li>
            ))}
        </ul>
      )}
      <p className="pr-body">{review.body}</p>
      {session.user && (
        <>
          <button type="button" className="text-button" onClick={() => setReporting(true)}>
            <Flag size={14} aria-hidden="true" /> {t('pr.report')}
          </button>
          <ReportDialog
            open={reporting}
            onOpenChange={setReporting}
            target="content"
            maxLength={1000}
            send={(reason) =>
              api(
                '/people/reviews/' + review.id + '/reports',
                { method: 'POST', body: JSON.stringify({ reason }) },
                session.csrfToken,
              )
            }
          />
        </>
      )}
    </li>
  );
}

/** Ratings tab of a person page: own rating, community numbers and readable reviews. */
export function PersonRatings({ personId, name }: { personId: number; name: string }) {
  const { t } = useI18n();
  const query = usePersonRatings(personId);
  const stats = query.data;
  if (!stats) return <div className="skeleton skeleton-block" />;
  return (
    <section className="detail-section person-ratings" aria-labelledby="person-ratings-title">
      <h2 id="person-ratings-title">{t('pr.title')}</h2>
      <div className="pr-grid">
        <OwnRating personId={personId} name={name} stats={stats} />
        <Community stats={stats} />
      </div>
      <h3 className="pr-reviews-title">{t('pr.reviews')}</h3>
      {stats.reviews.length === 0 ? (
        <p className="inline-empty">{t('pr.reviewsEmpty')}</p>
      ) : (
        <ul className="pr-reviews">
          {stats.reviews.map((review) => (
            <ReviewItem key={review.id} review={review} set={stats.set} />
          ))}
        </ul>
      )}
    </section>
  );
}
