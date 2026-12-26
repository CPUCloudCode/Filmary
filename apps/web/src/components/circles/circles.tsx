'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CalendarClock, Check, Plus, UsersRound, X } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type { UserRef, WatchCircleSummary } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { Avatar } from '../shared/media/media';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { useFriendUsers } from '../parties/party-actions';
import { usePartyTitle } from '../parties/party-season';
import { useCircleActions, useCircles } from './circle-actions';
import { CircleBadge, circleTone } from './circle-tone';

/** Friends to pick for an invitation; people already in the circle are left out. */
export function FriendChecklist({
  value,
  onChange,
  exclude = [],
}: {
  value: string[];
  onChange: (value: string[]) => void;
  exclude?: string[];
}) {
  const { t } = useI18n();
  const friends = useFriendUsers();
  const items = (friends.data ?? []).filter((friend) => !exclude.includes(friend.username));
  if (friends.isLoading) return <div className="skeleton skeleton-line" />;
  if (!items.length) return <p className="field-hint">{t('circle.noFriends')}</p>;
  return (
    <ul className="circle-friends">
      {items.map((friend) => (
        <li key={friend.username}>
          <label className="check-row">
            <input
              type="checkbox"
              checked={value.includes(friend.username)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, friend.username]
                    : value.filter((name) => name !== friend.username),
                )
              }
            />
            <Avatar name={friend.displayName} src={friend.avatarUrl} size="xs" />
            <span>{friend.displayName}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

function CreateCircleDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, error } = useI18n();
  const actions = useCircleActions();
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [invite, setInvite] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const circle = await actions.create({ name, description, invite });
      toast(t('circle.created'));
      onOpenChange(false);
      setName('');
      setDescription('');
      setInvite([]);
      router.push('/circles/' + circle.id);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('circle.new')}
      description={t('circle.newHint')}
      closeLabel={t('common.close')}
    >
      <form
        className="party-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="field">
          <span className="field-label">{t('circle.name')}</span>
          <input
            type="text"
            value={name}
            maxLength={60}
            required
            autoFocus
            placeholder={t('circle.namePlaceholder')}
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
          <span className="field-label">{t('circle.inviteFriends')}</span>
          <FriendChecklist value={invite} onChange={setInvite} />
          <span className="field-hint">{t('circle.inviteHint')}</span>
        </div>
        <div className="button-row end">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            <Plus size={15} /> {t('circle.create')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Faces({ people, count }: { people: UserRef[]; count: number }) {
  const { tp } = useI18n();
  return (
    <span className="circle-faces">
      <span className="circle-faces-stack" aria-hidden="true">
        {people.slice(0, 5).map((person) => (
          <Avatar
            key={person.username}
            name={person.displayName}
            src={person.avatarUrl}
            size="xs"
          />
        ))}
      </span>
      <span className="muted small">{tp('circle.memberCount', count)}</span>
    </span>
  );
}

function CircleCard({ circle }: { circle: WatchCircleSummary }) {
  const { t, tp, f, error } = useI18n();
  const partyTitle = usePartyTitle();
  const actions = useCircleActions();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<unknown>, done: string, open?: boolean) => {
    setBusy(true);
    try {
      await task();
      toast(done);
      if (open) router.push('/circles/' + circle.id);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  if (!circle.joined)
    return (
      <li className="circle-card is-invite" style={circleTone(circle.id)}>
        <div className="circle-card-body">
          <p className="circle-invite-line">
            {circle.invitedBy && (
              <Avatar
                name={circle.invitedBy.displayName}
                src={circle.invitedBy.avatarUrl}
                size="xs"
              />
            )}
            {t('circle.invitedBy', { name: circle.invitedBy?.displayName ?? '' })}
          </p>
          <span className="circle-card-head">
            <CircleBadge name={circle.name} />
            <h2>{circle.name}</h2>
          </span>
          {circle.description && <p className="muted">{circle.description}</p>}
          <span className="muted small">{tp('circle.memberCount', circle.memberCount)}</span>
        </div>
        <div className="button-row">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void run(() => actions.join(circle.id), t('circle.joined'), true)}
          >
            <Check size={14} /> {t('circle.accept')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => actions.leave(circle.id), t('circle.declined'))}
          >
            <X size={14} /> {t('circle.decline')}
          </Button>
        </div>
      </li>
    );
  return (
    <li className="circle-card" style={circleTone(circle.id)}>
      <Link href={'/circles/' + circle.id} className="circle-card-body">
        <span className="circle-card-head">
          <CircleBadge name={circle.name} />
          <h2>{circle.name}</h2>
        </span>
        {circle.description && <p className="muted">{circle.description}</p>}
        <Faces people={circle.members} count={circle.memberCount} />
        <span className="circle-card-stats">
          {tp('circle.openCount', circle.openCandidates)}
          {circle.unvoted > 0 && (
            <span className="chip circle-unvoted">{tp('circle.unvoted', circle.unvoted)}</span>
          )}
        </span>
        {circle.nextSession && (
          <span className="circle-card-session">
            <CalendarClock size={14} aria-hidden="true" />
            {partyTitle(circle.nextSession.media.title, circle.nextSession.season)}
            {' · '}
            {circle.nextSession.startsAt
              ? f.dateTime(circle.nextSession.startsAt)
              : t('party.noDate')}
          </span>
        )}
      </Link>
    </li>
  );
}

/** /circles: own watch circles and open invitations. */
export function CirclesPage() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const query = useCircles();
  const [creating, setCreating] = useState(false);
  if (!session.user && !loading)
    return (
      <div className="container page narrow">
        <LoginPrompt title={t('circle.nav')} text={t('circle.login')} returnTo="/circles" />
      </div>
    );
  const items = query.data?.items ?? [];
  const invites = items.filter((item) => !item.joined);
  const joined = items.filter((item) => item.joined);
  return (
    <div className="container page">
      <PageHeader
        title={t('circle.nav')}
        description={t('circle.intro')}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus size={15} /> {t('circle.new')}
          </Button>
        }
      />
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : !items.length ? (
        <EmptyState icon={UsersRound} title={t('circle.empty')}>
          <p>{t('circle.emptyText')}</p>
        </EmptyState>
      ) : (
        <>
          {invites.length > 0 && (
            <section aria-labelledby="circle-invites-title" className="circle-section">
              <h2 id="circle-invites-title">{t('circle.invites')}</h2>
              <ul className="circle-list">
                {invites.map((circle) => (
                  <CircleCard key={circle.id} circle={circle} />
                ))}
              </ul>
            </section>
          )}
          {joined.length > 0 && (
            <ul className="circle-list">
              {joined.map((circle) => (
                <CircleCard key={circle.id} circle={circle} />
              ))}
            </ul>
          )}
        </>
      )}
      <CreateCircleDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
