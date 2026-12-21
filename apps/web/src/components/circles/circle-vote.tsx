'use client';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Copy, UsersRound, Vote } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { api, ApiError } from '@taleshelf/ui/api';
import type { CircleLinkView, CircleVote } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar, PosterImage } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';

const voteKeys: Record<CircleVote, MessageKey> = {
  YES: 'circle.voteYes',
  MAYBE: 'circle.voteMaybe',
  NO: 'circle.voteNo',
};
/** Shared link → the personal link handed out after voting on this device. */
const personalKey = (token: string) => 'taleshelf-circle-vote:' + token;

/**
 * Voting through a circle link (/vote/<token>), without an account. The shared link asks for a
 * name; the first vote hands out a personal link that replaces the address, so votes can be
 * changed later. Nothing but this circle's open titles is reachable with either link.
 */
export function CircleVotePage({ token: initial }: { token: string }) {
  const { t, f, error } = useI18n();
  const client = useQueryClient();
  const toast = useToast();
  const [token, setToken] = useState(initial);
  const [fresh, setFresh] = useState(false);
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<Record<string, CircleVote | null>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const personal = window.localStorage.getItem(personalKey(initial));
    if (personal && personal !== initial) {
      setToken(personal);
      window.history.replaceState(null, '', '/vote/' + personal);
    }
  }, [initial]);
  const query = useQuery({
    queryKey: ['circle-vote', token],
    retry: false,
    queryFn: () => api<CircleLinkView>('/circle-links/' + token),
  });
  // A personal link that no longer works is forgotten on this device.
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 404 && token !== initial) {
      window.localStorage.removeItem(personalKey(initial));
      setToken(initial);
      window.history.replaceState(null, '', '/vote/' + initial);
    }
  }, [query.error, token, initial]);
  const view = query.data;
  if (query.error)
    return (
      <div className="container page narrow">
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState icon={UsersRound} title={t('circleVote.notFound')}>
            <p>{t('circleVote.notFoundText')}</p>
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  if (!view)
    return (
      <div className="container page narrow">
        <div className="skeleton skeleton-block" />
      </div>
    );
  const chosen = (id: string, mine: CircleVote | null) => (id in draft ? draft[id]! : mine);
  const changes = Object.keys(draft).length;
  const send = async () => {
    if (!view.guest && !name.trim()) return;
    setBusy(true);
    try {
      const next = await api<CircleLinkView>('/circle-links/' + token + '/votes', {
        method: 'POST',
        body: JSON.stringify({ ...(view.guest ? {} : { name: name.trim() }), votes: draft }),
      });
      setDraft({});
      if (next.personalToken) {
        window.localStorage.setItem(personalKey(initial), next.personalToken);
        window.history.replaceState(null, '', '/vote/' + next.personalToken);
        client.setQueryData(['circle-vote', next.personalToken], next);
        setToken(next.personalToken);
        setFresh(true);
      } else client.setQueryData(['circle-vote', token], next);
      toast(t('circleVote.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const personalUrl =
    typeof window === 'undefined' ? '' : window.location.origin + '/vote/' + token;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(personalUrl);
      toast(t('invite.copied'));
    } catch {
      window.prompt(t('invite.copy'), personalUrl);
    }
  };
  return (
    <div className="container page narrow circle-vote-page">
      <header className="circle-vote-head">
        <p className="invite-host">
          <Avatar name={view.sharedBy.displayName} src={view.sharedBy.avatarUrl} size="xs" />
          {t('circleVote.sharedBy', { name: view.sharedBy.displayName })}
        </p>
        <h1>{view.circle.name}</h1>
        {view.circle.description && <p className="muted">{view.circle.description}</p>}
        <p className="muted small">
          {t('circleVote.until', { date: f.dateTime(view.expiresAt) ?? '' })}
        </p>
      </header>
      {!view.candidates.length ? (
        <EmptyState icon={Vote} title={t('circleVote.empty')}>
          <p>{t('circleVote.emptyText')}</p>
        </EmptyState>
      ) : (
        <form
          className="party-form circle-vote-form"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {!view.guest && (
            <label className="field">
              <span className="field-label">{t('circleVote.name')}</span>
              <input
                type="text"
                value={name}
                maxLength={40}
                required
                onChange={(event) => setName(event.target.value)}
              />
              <span className="field-hint">{t('circleVote.nameHint')}</span>
            </label>
          )}
          {view.guest && <p className="muted">{t('circleVote.as', { name: view.guest.name })}</p>}
          <ul className="circle-vote-list">
            {view.candidates.map((item) => {
              const current = chosen(item.id, item.myVote);
              return (
                <li key={item.id}>
                  <PosterImage
                    path={item.media.posterPath}
                    title={item.media.title}
                    type={item.media.type}
                    size="w154"
                  />
                  <div>
                    <p className="circle-vote-title">
                      <strong>{item.media.title}</strong>
                      {item.media.releaseDate && (
                        <span className="muted small"> · {item.media.releaseDate.slice(0, 4)}</span>
                      )}
                    </p>
                    {item.note && <p className="muted small">„{item.note}“</p>}
                    <div
                      className="segmented circle-vote"
                      role="group"
                      aria-label={t('circle.voteOn', { title: item.media.title })}
                    >
                      {(['YES', 'MAYBE', 'NO'] as const).map((vote) => (
                        <button
                          key={vote}
                          type="button"
                          className={'is-' + vote.toLowerCase()}
                          aria-pressed={current === vote}
                          onClick={() =>
                            setDraft({ ...draft, [item.id]: current === vote ? null : vote })
                          }
                        >
                          {t(voteKeys[vote])}
                        </button>
                      ))}
                    </div>
                    {item.votes ? (
                      <p className="muted small">
                        {t('circle.tallyYes', { count: item.votes.yes })} ·{' '}
                        {t('circle.tallyMaybe', { count: item.votes.maybe })} ·{' '}
                        {t('circle.tallyNo', { count: item.votes.no })}
                      </p>
                    ) : (
                      <p className="muted small">{t('circle.votesHidden')}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="button-row end">
            <Button type="submit" disabled={busy || !changes || (!view.guest && !name.trim())}>
              {t('circleVote.send')}
            </Button>
          </div>
        </form>
      )}
      {view.guest && (
        <section className={'invite-personal' + (fresh ? ' is-fresh' : '')}>
          <p>{t('circleVote.personal')}</p>
          <div className="party-link-row">
            <input
              type="text"
              readOnly
              value={personalUrl}
              aria-label={t('invite.copy')}
              onFocus={(event) => event.target.select()}
            />
            <Button size="sm" variant="secondary" onClick={() => void copy()}>
              <Copy size={14} /> {t('invite.copy')}
            </Button>
          </div>
        </section>
      )}
      <p className="muted small invite-privacy">
        {t('circleVote.privacy')} <Link href="/about">{t('invite.about')}</Link>
      </p>
    </div>
  );
}
