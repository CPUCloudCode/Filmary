'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  Check,
  CircleHelp,
  Copy,
  Download,
  Mail,
  MailX,
  MapPin,
  PartyPopper,
  Ticket,
  Vote,
  X,
} from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { DateTimeField } from '../shared/forms/fields';
import type { PartyInviteView, PartyResponse, PartyVote } from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar, PosterImage } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { useSession } from '../shell/providers';
import { loginHref } from '../../lib/hooks';
import { usePartyActions } from './party-actions';
import { localInput } from './parties';
import { HostTime } from './party-dates';
import { AddPollDate } from './party-poll';
import { useSeasonLabel } from './party-season';
import { InviteShare } from './party-costs';

const answers = ['YES', 'MAYBE', 'NO'] as const;
const voteIcon = { YES: Check, MAYBE: CircleHelp, NO: X } as const;
/** Shared link → the personal link handed out after answering on this device. */
const personalKey = (token: string) => 'taleshelf-invite:' + token;

/**
 * Invitation page (/invite/<token>). Whoever is signed in answers with their account and
 * continues in the app. Without an account, the shared link asks for a name; answering hands out
 * a personal link that replaces the address, so the answer can be changed later or moved to an
 * account. Nothing but this one invitation is reachable with either link.
 */
export function InvitePage({ token: initial }: { token: string }) {
  const { t, f, error } = useI18n();
  const client = useQueryClient();
  const toast = useToast();
  const seasonLabel = useSeasonLabel();
  const router = useRouter();
  const { session, loading } = useSession();
  const actions = usePartyActions();
  const [token, setToken] = useState(initial);
  const [fresh, setFresh] = useState(false);
  // An earlier answer on this device: continue with the personal link.
  useEffect(() => {
    const personal = window.localStorage.getItem(personalKey(initial));
    if (personal && personal !== initial) {
      setToken(personal);
      window.history.replaceState(null, '', '/invite/' + personal);
    }
  }, [initial]);
  const query = useQuery({
    queryKey: ['invite', token],
    retry: false,
    queryFn: () => api<PartyInviteView>('/invites/' + token),
  });
  const view = query.data;
  const [name, setName] = useState('');
  const [response, setResponse] = useState<PartyResponse | null>(null);
  const [votes, setVotes] = useState<Record<string, PartyVote>>({});
  const [proposing, setProposing] = useState(false);
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [changingEmail, setChangingEmail] = useState(false);
  /** Signed in: own choice between the account and a name (someone else on this device). */
  const [byName, setByName] = useState<boolean | null>(null);
  const [loadedFor, setLoadedFor] = useState<PartyInviteView | null>(null);
  if (view && view !== loadedFor) {
    setLoadedFor(view);
    if (view.me) {
      setName(view.me.name);
      setResponse(view.me.response === 'PENDING' ? null : view.me.response);
      setVotes(view.me.votes);
    }
  }
  // A personal link that no longer works (removed by the host) is forgotten on this device.
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 404 && token !== initial) {
      window.localStorage.removeItem(personalKey(initial));
      setToken(initial);
      window.history.replaceState(null, '', '/invite/' + initial);
    }
  }, [query.error, token, initial]);

  if (query.error)
    return (
      <div className="container page narrow">
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState icon={PartyPopper} title={t('invite.notFound')}>
            <p>{t('invite.notFoundText')}</p>
            {session.user && (
              <Link className="button button-secondary button-sm" href="/parties">
                {t('invite.toParties')}
              </Link>
            )}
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

  const poll = view.options.length > 0;
  const closed = view.cancelled || view.past;
  // Hosts and account guests answer in the app; the form is only for a guest by name then.
  const open = !view.viewer || !!view.me;
  const account = open ? view.account : null;
  const asAccount = !!account && !(byName ?? view.viewer === 'GUEST');
  const signedOut = !loading && !session.user;
  const join = async (body: { response?: string; votes?: typeof votes; addOption?: string }) => {
    setBusy(true);
    try {
      const party = await actions.join({ token, ...body });
      // The answer by name is part of the account now, its personal link is gone.
      if (view.me) window.localStorage.removeItem(personalKey(initial));
      toast(t('invite.joined'));
      router.push('/parties#party-' + party.id);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const send = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      const next = await api<PartyInviteView>('/invites/' + token + '/response', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (next.personalToken) {
        window.localStorage.setItem(personalKey(initial), next.personalToken);
        window.history.replaceState(null, '', '/invite/' + next.personalToken);
        client.setQueryData(['invite', next.personalToken], next);
        setToken(next.personalToken);
        setFresh(true);
      } else client.setQueryData(['invite', token], next);
      toast(done);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const cost = async (body: { costs: string[]; paid: boolean } | { own: boolean }) => {
    try {
      const next = await api<PartyInviteView>('/invites/' + token + '/costs', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      client.setQueryData(['invite', token], next);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    }
  };
  const submit = () => {
    if (asAccount) {
      void join({ ...(response ? { response } : {}), ...(poll ? { votes } : {}) });
      return;
    }
    if (!view.me && !name.trim()) return;
    void send(
      {
        ...(!view.me || name.trim() !== view.me.name ? { name: name.trim() } : {}),
        ...(response ? { response } : {}),
        ...(poll ? { votes } : {}),
      },
      t('invite.saved'),
    );
  };
  const named = asAccount || !!view.me || !!name.trim();
  const ready = named && (poll ? Object.keys(votes).length > 0 : !!response);
  const personalUrl =
    typeof window === 'undefined' ? '' : window.location.origin + '/invite/' + token;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(personalUrl);
      toast(t('invite.copied'));
    } catch {
      window.prompt(t('invite.copy'), personalUrl);
    }
  };
  const KindIcon = view.kind === 'CINEMA' ? Ticket : PartyPopper;

  return (
    <div className="container page narrow invite-page">
      {view.viewer && (
        <p className="notice invite-viewer">
          {t(view.viewer === 'HOST' ? 'invite.yoursHost' : 'invite.yoursGuest')}{' '}
          <Link href={'/parties' + (view.partyId ? '#party-' + view.partyId : '')}>
            {t('invite.openApp')}
          </Link>
        </p>
      )}
      <article className="invite-card">
        <div className="invite-poster">
          <PosterImage
            path={view.media.posterPath}
            title={view.media.title}
            type={view.media.type}
            size="w342"
          />
        </div>
        <div className="invite-body">
          <p className="invite-host">
            <Avatar name={view.host.displayName} src={view.host.avatarUrl} size="sm" />
            {t('invite.title', { name: view.host.displayName })}
          </p>
          <h1>
            {view.media.title}
            {view.season !== null && (
              <span className="invite-season">{seasonLabel(view.season)}</span>
            )}
          </h1>
          <p className="invite-meta">
            <KindIcon size={15} aria-hidden="true" />
            {t(('invite.kind.' + view.kind) as MessageKey)}
          </p>
          <p className="invite-meta">
            <CalendarClock size={15} aria-hidden="true" />
            {view.startsAt ? (
              <>
                <time dateTime={view.startsAt}>{f.dateTime(view.startsAt)}</time>
                <HostTime
                  at={view.startsAt}
                  zone={view.hostTimezone}
                  name={view.host.displayName}
                />
              </>
            ) : poll ? (
              t('party.pollCount', { count: view.options.length })
            ) : (
              t('invite.noDate')
            )}
          </p>
          {view.location && (
            <p className="invite-meta">
              <MapPin size={15} aria-hidden="true" /> {view.location}
            </p>
          )}
          {view.note && <q className="reco-note">{view.note}</q>}
          {!poll && (
            <p className="muted small">
              {t('invite.counts', {
                yes: view.counts.YES,
                maybe: view.counts.MAYBE,
                no: view.counts.NO,
              })}
            </p>
          )}
          {view.startsAt && !view.cancelled && (
            <a
              className="button button-secondary button-sm"
              href={'/api/invites/' + token + '/ics'}
            >
              <Download size={14} aria-hidden="true" /> {t('invite.ics')}
            </a>
          )}
        </div>
      </article>

      {view.costs && view.me && (
        <InviteShare
          costs={view.costs}
          canChoose={!closed && view.me.response !== 'NO'}
          onSend={cost}
        />
      )}

      {view.cancelled ? (
        <p className="notice">{t('invite.cancelled')}</p>
      ) : view.past ? (
        <p className="notice">{t('invite.past')}</p>
      ) : !open ? null : (
        <form
          className="invite-form party-form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {asAccount ? (
            <div className="invite-account">
              <Avatar name={account.displayName} src={account.avatarUrl} size="sm" />
              <div>
                <p>
                  {t('invite.asAccount')} <strong>{account.displayName}</strong>
                </p>
                <p className="field-hint">
                  {view.me
                    ? t('invite.takeOver', { name: view.me.name })
                    : t('invite.asAccountHint', { name: view.host.displayName })}
                </p>
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={() => setByName(true)}>
                {t('invite.useName')}
              </Button>
            </div>
          ) : (
            <div className="invite-name">
              <label className="field">
                <span className="field-label">{t('invite.name')}</span>
                <input
                  type="text"
                  value={name}
                  maxLength={40}
                  required
                  autoComplete="name"
                  onChange={(event) => setName(event.target.value)}
                />
                <span className="field-hint">
                  {t('invite.nameHint', { name: view.host.displayName })}
                </span>
              </label>
              {account && (
                <Button type="button" size="sm" variant="ghost" onClick={() => setByName(false)}>
                  {t('invite.useAccount')}
                </Button>
              )}
              {signedOut && (
                <p className="invite-sign-in">
                  {t(view.me ? 'invite.signInTakeOver' : 'invite.signInText')}{' '}
                  <a href={loginHref('/invite/' + token)}>{t('nav.login')}</a>
                </p>
              )}
            </div>
          )}
          {poll ? (
            <fieldset className="invite-poll">
              <legend className="field-label">
                <Vote size={14} aria-hidden="true" /> {t('invite.poll')}
              </legend>
              <ul>
                {view.options.map((option) => (
                  <li key={option.id}>
                    <div>
                      <time dateTime={option.startsAt}>{f.dateTime(option.startsAt)}</time>
                      <HostTime
                        at={option.startsAt}
                        zone={view.hostTimezone}
                        name={view.host.displayName}
                      />
                      {option.byGuest && <small className="muted">{t('invite.pollByGuest')}</small>}
                      <small className="muted">
                        {t('party.pollVoters', {
                          yes: option.yes,
                          maybe: option.maybe,
                          no: option.no,
                        })}
                      </small>
                    </div>
                    <div
                      className="segmented party-answer"
                      role="group"
                      aria-label={f.dateTime(option.startsAt) ?? ''}
                    >
                      {answers.map((value) => {
                        const Icon = voteIcon[value];
                        return (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={votes[option.id] === value}
                            className={'is-' + value.toLowerCase()}
                            onClick={() => setVotes({ ...votes, [option.id]: value })}
                          >
                            <Icon size={13} aria-hidden="true" />{' '}
                            {t(('party.vote.' + value) as MessageKey)}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ul>
              {!Object.keys(votes).length && <p className="field-hint">{t('invite.needVote')}</p>}
              {view.canAddOption && (
                <AddPollDate
                  after={view.options[view.options.length - 1]?.startsAt}
                  busy={busy || !named}
                  onAdd={(at) =>
                    asAccount
                      ? join({ ...(Object.keys(votes).length ? { votes } : {}), addOption: at })
                      : send(
                          { ...(view.me ? {} : { name: name.trim() }), addOption: at },
                          t('party.pollGuestAdded'),
                        )
                  }
                />
              )}
            </fieldset>
          ) : (
            <div className="field">
              <span className="field-label" id="invite-answer">
                {t('invite.answer')}
              </span>
              <div className="segmented party-answer" role="group" aria-labelledby="invite-answer">
                {answers.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={response === value}
                    className={'is-' + value.toLowerCase()}
                    onClick={() => setResponse(value)}
                  >
                    {t(('party.answer.' + value) as MessageKey)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="button-row">
            <Button type="submit" disabled={busy || !ready}>
              <Check size={15} /> {t(!asAccount && view.me ? 'invite.update' : 'invite.send')}
            </Button>
          </div>
        </form>
      )}

      {view.me && !asAccount && !closed && !poll && (
        <section className="invite-propose">
          {view.me.proposedAt && !proposing ? (
            <p>
              <CalendarPlus size={14} aria-hidden="true" />{' '}
              {t('invite.proposed', { date: f.dateTime(view.me.proposedAt) ?? '' })}{' '}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void send({ proposedAt: null }, t('party.proposalWithdrawn'))}
              >
                {t('invite.withdraw')}
              </Button>
            </p>
          ) : proposing ? (
            <form
              className="party-form"
              onSubmit={(event) => {
                event.preventDefault();
                void send({ proposedAt: new Date(when).toISOString() }, t('party.proposed')).then(
                  (ok) => ok && setProposing(false),
                );
              }}
            >
              <div className="field">
                <span className="field-label">{t('invite.propose')}</span>
                <DateTimeField
                  ariaLabel={t('invite.propose')}
                  value={when}
                  min={localInput(new Date())}
                  required
                  autoFocus
                  onValueChange={setWhen}
                />
                <span className="field-hint">
                  {t('invite.proposeHint', { name: view.host.displayName })}
                </span>
              </div>
              <div className="button-row">
                <Button type="button" variant="secondary" onClick={() => setProposing(false)}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={busy || !when}>
                  <CalendarPlus size={15} /> {t('invite.proposeSend')}
                </Button>
              </div>
            </form>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setWhen(
                  localInput(
                    new Date(
                      (view.startsAt ? new Date(view.startsAt).getTime() : Date.now()) + 86_400_000,
                    ),
                  ),
                );
                setProposing(true);
              }}
            >
              <CalendarPlus size={14} /> {t('invite.propose')}
            </Button>
          )}
        </section>
      )}

      {view.canMail && open && !asAccount && !closed && (
        <section className="invite-mail" aria-labelledby="invite-mail-title">
          <h2 id="invite-mail-title" className="field-label">
            <Mail size={14} aria-hidden="true" /> {t('invite.mailTitle')}
          </h2>
          {view.me?.email && !changingEmail ? (
            <>
              <p>
                {t(view.me.email.confirmed ? 'invite.mailOn' : 'invite.mailPending', {
                  address: view.me.email.address,
                })}
              </p>
              <div className="button-row">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setEmail('');
                    setChangingEmail(true);
                  }}
                >
                  {t('invite.mailChange')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void send({ email: null }, t('invite.mailStopped'))}
                >
                  <MailX size={14} /> {t('invite.mailStop')}
                </Button>
              </div>
            </>
          ) : (
            <form
              className="party-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!view.me && !name.trim()) return;
                void send(
                  {
                    ...(view.me ? {} : { name: name.trim() }),
                    email: email.trim(),
                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  },
                  t('invite.mailSent'),
                ).then((ok) => ok && setChangingEmail(false));
              }}
            >
              <label className="field">
                <span className="field-label">{t('invite.mailAddress')}</span>
                <input
                  type="email"
                  value={email}
                  maxLength={254}
                  required
                  autoComplete="email"
                  onChange={(event) => setEmail(event.target.value)}
                />
                <span className="field-hint">{t('invite.mailHint')}</span>
              </label>
              {!view.me && !name.trim() && (
                <p className="field-hint">{t('invite.mailNeedsName')}</p>
              )}
              <div className="button-row">
                {changingEmail && (
                  <Button type="button" variant="secondary" onClick={() => setChangingEmail(false)}>
                    {t('common.cancel')}
                  </Button>
                )}
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={busy || !email.trim() || (!view.me && !name.trim())}
                >
                  <Mail size={15} /> {t('invite.mailSend')}
                </Button>
              </div>
            </form>
          )}
        </section>
      )}

      {view.me && !asAccount && (
        <section className={'invite-personal' + (fresh ? ' is-fresh' : '')}>
          <p>{t('invite.personal')}</p>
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
        {t(asAccount || !open ? 'invite.privacyAccount' : 'invite.privacy')}{' '}
        <Link href="/about">{t('invite.about')}</Link>
      </p>
    </div>
  );
}
