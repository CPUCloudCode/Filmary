'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  Check,
  Clapperboard,
  Clock,
  LogOut,
  PartyPopper,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { Button, Dialog, Select } from '@filmary/ui';
import { ApiError, api } from '@filmary/ui/api';
import {
  CIRCLE_PROVIDERS_MAX,
  type CircleCandidateItem,
  type CircleVote,
  type Discovery,
  type MediaCard,
  type StreamingProviderOption,
  type WatchCircleDetail,
} from '@filmary/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { mediaHref } from '../../lib/links';
import { tmdbImage } from '../../lib/format';
import { useSession } from '../shell/providers';
import { Avatar, PosterImage } from '../shared/media/media';
import { EmptyState, ErrorState, LoginPrompt } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { ProviderLogo } from '../planning/streaming';
import { PartyDialog } from '../parties/party-form';
import { useCircle, useCircleActions } from './circle-actions';
import { FriendChecklist } from './circles';

type Actions = ReturnType<typeof useCircleActions>;

/** Runs a circle write with a toast for the outcome; returns whether it worked. */
function useRun() {
  const { error } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await task();
      if (done) toast(done);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function useDebounced(value: string, delay = 250) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return current;
}

/** Title search (movies and series) for a new proposal. */
function TitleSearch({ onPick, taken }: { onPick: (media: MediaCard) => void; taken: string[] }) {
  const { t, typeLabel } = useI18n();
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const titles = useQuery({
    queryKey: ['circle-search', q],
    enabled: q.length >= 2,
    staleTime: 60_000,
    queryFn: () => api<Discovery>('/catalog?' + new URLSearchParams({ type: 'ALL', q })),
  });
  const options = (titles.data?.items ?? []).slice(0, 8);
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [q]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter' && options[active]) {
      event.preventDefault();
      onPick(options[active]!);
    }
  };
  return (
    <div className="entity-search">
      <label className="entity-search-input">
        <Search size={16} aria-hidden="true" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('circle.searchTitle')}
          aria-label={t('circle.searchTitle')}
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls="circle-title-results"
          aria-activedescendant={options[active] ? 'circle-title-' + active : undefined}
        />
      </label>
      {q.length >= 2 && (
        <ul className="entity-results" id="circle-title-results" role="listbox">
          {titles.data && !titles.data.configured && (
            <li className="entity-empty">{t('circle.searchUnconfigured')}</li>
          )}
          {options.map((item, index) => {
            const image = tmdbImage(item.posterPath, 'w92');
            const already = taken.includes(item.id);
            return (
              <li key={item.id} role="presentation">
                <button
                  type="button"
                  id={'circle-title-' + index}
                  role="option"
                  aria-selected={index === active}
                  className="entity-option is-media"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => onPick(item)}
                >
                  <span className="entity-thumb">
                    {image ? <img src={image} alt="" /> : <Clapperboard size={15} />}
                  </span>
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {typeLabel(item.type)}
                      {item.releaseDate ? ' · ' + item.releaseDate.slice(0, 4) : ''}
                      {already ? ' · ' + t('circle.alreadyProposed') : ''}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
          {!titles.isFetching && titles.data?.configured && !options.length && (
            <li className="entity-empty">{t('forum.noResults')}</li>
          )}
        </ul>
      )}
    </div>
  );
}

function ProposeDialog({
  circle,
  actions,
  open,
  onOpenChange,
}: {
  circle: WatchCircleDetail;
  actions: Actions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const { busy, run } = useRun();
  const [media, setMedia] = useState<MediaCard | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!open) {
      setMedia(null);
      setNote('');
    }
  }, [open]);
  const taken = circle.candidates.map((item) => item.media.id);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('circle.propose')}
      description={t('circle.proposeHint')}
      closeLabel={t('common.close')}
    >
      {!media ? (
        <TitleSearch onPick={setMedia} taken={taken} />
      ) : (
        <form
          className="party-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () => actions.propose(circle.id, media.id, note),
              t('circle.proposed', { title: media.title }),
            ).then((ok) => ok && onOpenChange(false));
          }}
        >
          <div className="circle-propose-pick">
            <PosterImage path={media.posterPath} title={media.title} type={media.type} size="w92" />
            <div>
              <strong>{media.title}</strong>
              <Button type="button" size="sm" variant="ghost" onClick={() => setMedia(null)}>
                {t('circle.otherTitle')}
              </Button>
            </div>
          </div>
          <label className="field">
            <span className="field-label">
              {t('circle.note')} <span className="muted">({t('forum.optional')})</span>
            </span>
            <input
              type="text"
              value={note}
              maxLength={200}
              placeholder={t('circle.notePlaceholder')}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <p className="field-hint">{t('circle.proposeVote')}</p>
          <div className="button-row end">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              <Plus size={15} /> {t('circle.proposeAction')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

const voteKeys: Record<CircleVote, MessageKey> = {
  YES: 'circle.voteYes',
  MAYBE: 'circle.voteMaybe',
  NO: 'circle.voteNo',
};

function VoteControl({
  circleId,
  candidate,
  actions,
}: {
  circleId: string;
  candidate: CircleCandidateItem;
  actions: Actions;
}) {
  const { t } = useI18n();
  const { busy, run } = useRun();
  return (
    <div
      className="segmented circle-vote"
      role="group"
      aria-label={t('circle.voteOn', { title: candidate.media.title })}
    >
      {(['YES', 'MAYBE', 'NO'] as const).map((vote) => (
        <button
          key={vote}
          type="button"
          className={'is-' + vote.toLowerCase()}
          aria-pressed={candidate.myVote === vote}
          disabled={busy}
          onClick={() =>
            void run(() =>
              actions.vote(circleId, candidate.id, candidate.myVote === vote ? null : vote),
            )
          }
        >
          {t(voteKeys[vote])}
        </button>
      ))}
    </div>
  );
}

function Tally({ candidate }: { candidate: CircleCandidateItem }) {
  const { t, tp } = useI18n();
  if (!candidate.votes) return <p className="circle-tally is-hidden">{t('circle.votesHidden')}</p>;
  const votes = candidate.votes;
  return (
    <div className="circle-tally">
      <p>
        <span className="circle-count is-yes">{t('circle.tallyYes', { count: votes.yes })}</span>
        <span className="circle-count is-maybe">
          {t('circle.tallyMaybe', { count: votes.maybe })}
        </span>
        <span className="circle-count is-no">{t('circle.tallyNo', { count: votes.no })}</span>
        {votes.missing > 0 && (
          <span className="muted">{tp('circle.tallyMissing', votes.missing)}</span>
        )}
      </p>
      <ul className="circle-voters" aria-label={t('circle.voters')}>
        {votes.voters.map((voter) => (
          <li key={voter.user.username} className={'is-' + voter.vote.toLowerCase()}>
            <Avatar name={voter.user.displayName} src={voter.user.avatarUrl} size="xs" />
            <span>
              {voter.user.displayName}: {t(voteKeys[voter.vote])}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Reasons({ candidate }: { candidate: CircleCandidateItem }) {
  const { t } = useI18n();
  if (!candidate.reasons.length) return null;
  return (
    <ul className="circle-reasons">
      {candidate.reasons.map((reason) => (
        <li
          key={reason}
          className={
            reason === 'OBJECTION' || reason === 'OVER_BUDGET' || reason === 'NOT_AVAILABLE'
              ? 'is-against'
              : reason === 'WAITING'
                ? 'is-neutral'
                : 'is-for'
          }
        >
          {t(('circle.reason.' + reason) as MessageKey)}
        </li>
      ))}
    </ul>
  );
}

function CandidateCard({
  circle,
  candidate,
  actions,
  picked,
  onPlan,
}: {
  circle: WatchCircleDetail;
  candidate: CircleCandidateItem;
  actions: Actions;
  picked: boolean;
  onPlan: (media: MediaCard) => void;
}) {
  const { t, f } = useI18n();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const media = candidate.media;
  return (
    <li
      className={'circle-candidate' + (picked ? ' is-pick' : '')}
      id={'candidate-' + candidate.id}
    >
      <Link href={mediaHref(media)} className="circle-candidate-poster">
        <PosterImage path={media.posterPath} title={media.title} type={media.type} size="w154" />
      </Link>
      <div className="circle-candidate-body">
        <div className="circle-candidate-head">
          <h3>
            <Link href={mediaHref(media)}>{media.title}</Link>
          </h3>
          <p className="muted small">
            {media.releaseDate?.slice(0, 4)}
            {candidate.runtimeMinutes ? (
              <>
                {' · '}
                <Clock size={12} aria-hidden="true" />{' '}
                {media.type === 'TV'
                  ? t('circle.perEpisode', { time: f.runtime(candidate.runtimeMinutes) ?? '' })
                  : f.runtime(candidate.runtimeMinutes)}
              </>
            ) : null}
            {candidate.overBudget && (
              <span className="chip circle-chip-warn">{t('circle.overBudget')}</span>
            )}
          </p>
          {candidate.providers.length > 0 && (
            <p className="circle-providers" aria-label={t('circle.availableOn')}>
              {candidate.providers.map((provider) => (
                <span key={provider.id} title={provider.name}>
                  <ProviderLogo provider={provider} size={22} />
                  <span className="sr-only">{provider.name}</span>
                </span>
              ))}
            </p>
          )}
          {candidate.addedBy && (
            <p className="muted small circle-proposer">
              {t('circle.proposedBy', { name: candidate.addedBy.displayName })}
              {candidate.note ? ': „' + candidate.note + '“' : ''}
            </p>
          )}
        </div>
        {!candidate.done && (
          <VoteControl circleId={circle.id} candidate={candidate} actions={actions} />
        )}
        {!candidate.done && <Tally candidate={candidate} />}
        {!candidate.done && <Reasons candidate={candidate} />}
        <div className="button-row circle-candidate-actions">
          {!candidate.done && (
            <Button
              size="sm"
              variant={picked ? 'primary' : 'secondary'}
              onClick={() => onPlan(media)}
            >
              <PartyPopper size={14} /> {t('circle.plan')}
            </Button>
          )}
          {candidate.canEdit && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(
                  () => actions.updateCandidate(circle.id, candidate.id, { done: !candidate.done }),
                  t(candidate.done ? 'circle.reopened' : 'circle.markedDone'),
                )
              }
            >
              {candidate.done ? <RotateCcw size={14} /> : <Check size={14} />}{' '}
              {t(candidate.done ? 'circle.reopen' : 'circle.markDone')}
            </Button>
          )}
          {candidate.canEdit && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={t('circle.removeTitle', { title: media.title })}
              onClick={async () => {
                if (
                  await confirm({
                    message: t('circle.removeConfirm', { title: media.title }),
                    action: t('circle.remove'),
                  })
                )
                  void run(
                    () => actions.removeCandidate(circle.id, candidate.id),
                    t('circle.removed'),
                  );
              }}
            >
              <Trash2 size={14} />
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

function MembersDialog({
  circle,
  actions,
  open,
  onOpenChange,
}: {
  circle: WatchCircleDetail;
  actions: Actions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const [invite, setInvite] = useState<string[]>([]);
  const me = session.user?.username;
  const owner = circle.role === 'OWNER';
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('circle.members')}
      description={t('circle.membersHint')}
      closeLabel={t('common.close')}
    >
      <ul className="circle-member-list">
        {circle.members.map((member) => {
          const self = member.user.username === me;
          const removable =
            circle.canManage &&
            !self &&
            member.role !== 'OWNER' &&
            (member.role !== 'ADMIN' || owner);
          return (
            <li key={member.user.username}>
              <Avatar name={member.user.displayName} src={member.user.avatarUrl} size="sm" />
              <span className="circle-member-name">
                <strong>{member.user.displayName}</strong>
                <small className="muted">
                  {member.joined
                    ? t(('circle.role.' + member.role) as MessageKey)
                    : t('circle.pending')}
                </small>
              </span>
              {owner && member.joined && !self && member.role !== 'OWNER' && (
                <Select
                  label={t('circle.roleLabel', { name: member.user.displayName })}
                  value={member.role}
                  onValueChange={(role) =>
                    void run(
                      () =>
                        actions.setRole(
                          circle.id,
                          member.user.username,
                          role as 'ADMIN' | 'MEMBER',
                        ),
                      t('circle.roleChanged'),
                    )
                  }
                  options={[
                    { value: 'MEMBER', label: t('circle.role.MEMBER') },
                    { value: 'ADMIN', label: t('circle.role.ADMIN') },
                  ]}
                />
              )}
              {removable && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={t(member.joined ? 'circle.removeMember' : 'circle.withdraw', {
                    name: member.user.displayName,
                  })}
                  onClick={async () => {
                    if (
                      !member.joined ||
                      (await confirm({
                        message: t('circle.removeMemberConfirm', {
                          name: member.user.displayName,
                        }),
                        action: t('circle.remove'),
                      }))
                    )
                      void run(
                        () => actions.removeMember(circle.id, member.user.username),
                        t(member.joined ? 'circle.memberRemoved' : 'circle.withdrawn'),
                      );
                  }}
                >
                  <Trash2 size={14} />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {circle.canManage && (
        <form
          className="party-form circle-invite-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => actions.invite(circle.id, invite), t('circle.invited')).then(
              (ok) => ok && setInvite([]),
            );
          }}
        >
          <div className="field">
            <span className="field-label">{t('circle.inviteFriends')}</span>
            <FriendChecklist
              value={invite}
              onChange={setInvite}
              exclude={circle.members.map((member) => member.user.username)}
            />
          </div>
          <div className="button-row end">
            <Button type="submit" size="sm" disabled={busy || !invite.length}>
              <UserPlus size={14} /> {t('circle.sendInvites')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

const budgets = [60, 90, 120, 150, 180, 240];

function SettingsDialog({
  circle,
  actions,
  open,
  onOpenChange,
}: {
  circle: WatchCircleDetail;
  actions: Actions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, f } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const [name, setName] = useState(circle.name);
  const [description, setDescription] = useState(circle.description);
  const [budget, setBudget] = useState(circle.budgetMinutes);
  const [region, setRegion] = useState(circle.region);
  const [providers, setProviders] = useState(circle.providers.map((item) => item.id));
  useEffect(() => {
    if (!open) return;
    setName(circle.name);
    setDescription(circle.description);
    setBudget(circle.budgetMinutes);
    setRegion(circle.region);
    setProviders(circle.providers.map((item) => item.id));
  }, [open, circle]);
  const regions = useQuery({
    queryKey: ['streaming-regions'],
    enabled: open,
    staleTime: 86400000,
    queryFn: () => api<{ items: string[] }>('/me/streaming/regions'),
  });
  const offered = useQuery({
    queryKey: ['streaming-providers', region],
    enabled: open && !!region,
    staleTime: 3600000,
    queryFn: () =>
      api<{ configured: boolean; region: string; items: StreamingProviderOption[] }>(
        '/me/streaming/providers?region=' + region,
      ),
  });
  const regionOptions = useMemo(
    () =>
      (regions.data?.items ?? [])
        .map((code) => ({ value: code, label: f.region(code) ?? code }))
        .sort((a, b) => String(a.label).localeCompare(String(b.label))),
    [regions.data, f],
  );
  const toggle = (id: number) =>
    setProviders((list) =>
      list.includes(id)
        ? list.filter((item) => item !== id)
        : list.length >= CIRCLE_PROVIDERS_MAX
          ? list
          : [...list, id],
    );
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('circle.settings')}
      closeLabel={t('common.close')}
    >
      <form
        className="party-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(
            () =>
              actions.update(circle.id, {
                name,
                description,
                budgetMinutes: budget,
                region,
                providerIds: region ? providers : [],
              }),
            t('circle.saved'),
          ).then((ok) => ok && onOpenChange(false));
        }}
      >
        <label className="field">
          <span className="field-label">{t('circle.name')}</span>
          <input
            type="text"
            value={name}
            required
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">
            {t('circle.description')} <span className="muted">({t('forum.optional')})</span>
          </span>
          <textarea
            value={description}
            rows={2}
            maxLength={300}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <div className="field">
          <span className="field-label">{t('circle.budget')}</span>
          <Select
            label={t('circle.budget')}
            value={budget === null ? 'none' : String(budget)}
            onValueChange={(value) => setBudget(value === 'none' ? null : Number(value))}
            options={[
              { value: 'none', label: t('circle.noBudget') },
              ...[...new Set([...budgets, ...(budget ? [budget] : [])])]
                .sort((a, b) => a - b)
                .map((minutes) => ({ value: String(minutes), label: f.runtime(minutes) ?? '' })),
            ]}
          />
          <span className="field-hint">{t('circle.budgetHint')}</span>
        </div>
        <div className="field">
          <span className="field-label">{t('circle.region')}</span>
          <Select
            label={t('circle.region')}
            value={region ?? 'none'}
            onValueChange={(value) => {
              setRegion(value === 'none' ? null : value);
              setProviders([]);
            }}
            options={[{ value: 'none', label: t('circle.noRegion') }, ...regionOptions]}
          />
        </div>
        {region && (
          <fieldset className="field circle-provider-picker">
            <legend className="field-label">{t('circle.services')}</legend>
            <span className="field-hint">{t('circle.servicesHint')}</span>
            {offered.data && !offered.data.configured ? (
              <p className="field-hint">{t('circle.searchUnconfigured')}</p>
            ) : (
              <ul>
                {(offered.data?.items ?? []).map((provider) => (
                  <li key={provider.id}>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={providers.includes(provider.id)}
                        disabled={
                          !providers.includes(provider.id) &&
                          providers.length >= CIRCLE_PROVIDERS_MAX
                        }
                        onChange={() => toggle(provider.id)}
                      />
                      <ProviderLogo provider={provider} size={22} />
                      <span>{provider.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        )}
        <div className="button-row end">
          {circle.role === 'OWNER' && (
            <Button
              type="button"
              variant="danger"
              className="circle-delete"
              disabled={busy}
              onClick={async () => {
                if (
                  await confirm({
                    message: t('circle.deleteConfirm', { name: circle.name }),
                    action: t('circle.delete'),
                  })
                ) {
                  const ok = await run(() => actions.remove(circle.id), t('circle.deleted'));
                  if (ok) router.push('/circles');
                }
              }}
            >
              <Trash2 size={14} /> {t('circle.delete')}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CircleView({ circle }: { circle: WatchCircleDetail }) {
  const { t, tp, f } = useI18n();
  const { session } = useSession();
  const router = useRouter();
  const confirm = useConfirm();
  const actions = useCircleActions();
  const { busy, run } = useRun();
  const [dialog, setDialog] = useState<'members' | 'settings' | 'propose' | null>(null);
  const [plan, setPlan] = useState<MediaCard | null>(null);
  const picks = circle.pick
    .map((id) => circle.candidates.find((item) => item.id === id))
    .filter((item): item is CircleCandidateItem => !!item);
  const rest = circle.candidates.filter((item) => !circle.pick.includes(item.id));
  const joined = circle.members.filter((member) => member.joined);
  const others = joined
    .filter((member) => member.user.username !== session.user?.username)
    .map((member) => member.user);
  const candidateProps = { circle, actions, onPlan: setPlan };
  return (
    <div className="container page circle-page">
      <nav className="circle-back">
        <Link href="/circles">{t('circle.back')}</Link>
      </nav>
      <header className="circle-header">
        <div>
          <h1>{circle.name}</h1>
          {circle.description && <p className="muted">{circle.description}</p>}
          <p className="circle-meta">
            <button
              type="button"
              className="circle-meta-members"
              onClick={() => setDialog('members')}
            >
              <span className="circle-faces-stack" aria-hidden="true">
                {joined.slice(0, 6).map((member) => (
                  <Avatar
                    key={member.user.username}
                    name={member.user.displayName}
                    src={member.user.avatarUrl}
                    size="xs"
                  />
                ))}
              </span>
              {tp('circle.memberCount', joined.length)}
            </button>
            {circle.budgetMinutes && (
              <span>
                <Clock size={14} aria-hidden="true" />{' '}
                {t('circle.budgetUpTo', { time: f.runtime(circle.budgetMinutes) ?? '' })}
              </span>
            )}
            {circle.region && (
              <span className="circle-meta-services">
                {f.region(circle.region)}
                {circle.providers.map((provider) => (
                  <span key={provider.id} title={provider.name}>
                    <ProviderLogo provider={provider} size={20} />
                  </span>
                ))}
              </span>
            )}
          </p>
        </div>
        <div className="button-row">
          <Button onClick={() => setDialog('propose')}>
            <Plus size={15} /> {t('circle.propose')}
          </Button>
          <Button variant="secondary" onClick={() => setDialog('members')}>
            <UsersRound size={15} /> {t('circle.members')}
          </Button>
          {circle.canManage && (
            <Button
              variant="secondary"
              size="icon"
              aria-label={t('circle.settings')}
              onClick={() => setDialog('settings')}
            >
              <Settings2 size={16} />
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (
                await confirm({
                  message: t(
                    joined.length <= 1 ? 'circle.leaveLastConfirm' : 'circle.leaveConfirm',
                    { name: circle.name },
                  ),
                  action: t('circle.leave'),
                })
              ) {
                const ok = await run(() => actions.leave(circle.id), t('circle.left'));
                if (ok) router.push('/circles');
              }
            }}
          >
            <LogOut size={15} /> {t('circle.leave')}
          </Button>
        </div>
      </header>

      {circle.sessions.length > 0 && (
        <section className="circle-section" aria-labelledby="circle-sessions-title">
          <h2 id="circle-sessions-title">{t('circle.sessions')}</h2>
          <ul className="circle-sessions">
            {circle.sessions.map((item) => (
              <li key={item.id} className={item.cancelled ? 'is-cancelled' : ''}>
                <CalendarClock size={15} aria-hidden="true" />
                <Link href={'/parties#party-' + item.id}>{item.media.title}</Link>
                <span className="muted">
                  {item.cancelled
                    ? t('circle.sessionCancelled')
                    : item.startsAt
                      ? f.dateTime(item.startsAt)
                      : t('party.noDate')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!circle.candidates.length ? (
        <EmptyState
          icon={Clapperboard}
          title={t('circle.noCandidates')}
          action={
            <Button onClick={() => setDialog('propose')}>
              <Plus size={15} /> {t('circle.propose')}
            </Button>
          }
        >
          <p>{t('circle.noCandidatesText')}</p>
        </EmptyState>
      ) : (
        <>
          <section className="circle-section" aria-labelledby="circle-pick-title">
            <h2 id="circle-pick-title">{t('circle.pick')}</h2>
            {picks.length ? (
              <>
                <p className="muted small">{t('circle.pickHint')}</p>
                <ul className="circle-candidates is-pick">
                  {picks.map((candidate) => (
                    <CandidateCard
                      key={candidate.id}
                      candidate={candidate}
                      picked
                      {...candidateProps}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <p className="circle-no-pick">{t('circle.noPick')}</p>
            )}
          </section>
          {rest.length > 0 && (
            <section className="circle-section" aria-labelledby="circle-open-title">
              <h2 id="circle-open-title">
                {picks.length ? t('circle.moreCandidates') : t('circle.candidates')}
              </h2>
              <ul className="circle-candidates">
                {rest.map((candidate) => (
                  <CandidateCard
                    key={candidate.id}
                    candidate={candidate}
                    picked={false}
                    {...candidateProps}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {circle.done.length > 0 && (
        <details className="circle-done">
          <summary>{tp('circle.doneCount', circle.done.length)}</summary>
          <ul className="circle-candidates is-done">
            {circle.done.map((candidate) => (
              <CandidateCard
                key={candidate.id}
                candidate={candidate}
                picked={false}
                {...candidateProps}
              />
            ))}
          </ul>
        </details>
      )}

      <ProposeDialog
        circle={circle}
        actions={actions}
        open={dialog === 'propose'}
        onOpenChange={(open) => setDialog(open ? 'propose' : null)}
      />
      <MembersDialog
        circle={circle}
        actions={actions}
        open={dialog === 'members'}
        onOpenChange={(open) => setDialog(open ? 'members' : null)}
      />
      {circle.canManage && (
        <SettingsDialog
          circle={circle}
          actions={actions}
          open={dialog === 'settings'}
          onOpenChange={(open) => setDialog(open ? 'settings' : null)}
        />
      )}
      {plan && (
        <PartyDialog
          media={plan}
          open
          onOpenChange={(open) => !open && setPlan(null)}
          circle={{ id: circle.id, members: others }}
        />
      )}
    </div>
  );
}

/** /circles/[id]: one watch circle with its candidates, votes and joint pick. */
export function CirclePage({ id }: { id: string }) {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const query = useCircle(id);
  if (!session.user && !loading)
    return (
      <div className="container page narrow">
        <LoginPrompt title={t('circle.nav')} text={t('circle.login')} returnTo={'/circles/' + id} />
      </div>
    );
  if (query.error)
    return (
      <div className="container page">
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState
            icon={UsersRound}
            title={t('circle.notFound')}
            action={
              <Button asChild variant="secondary">
                <Link href="/circles">{t('circle.back')}</Link>
              </Button>
            }
          >
            <p>{t('circle.notFoundText')}</p>
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  if (!query.data)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  return <CircleView circle={query.data} />;
}
