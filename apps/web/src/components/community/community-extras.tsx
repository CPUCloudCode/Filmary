'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import {
  Ban,
  BookOpen,
  Check,
  Clapperboard,
  Clock3,
  Globe2,
  Hash,
  KeyRound,
  Library,
  Lock,
  MailQuestion,
  ShieldCheck,
  ShieldOff,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  COMMUNITY_TAGS_MAX,
  communityAccessModes,
  communityBanDays,
  communityFocuses,
  communityKinds,
  communityLanguages,
  FORUM_REFERENCES_MAX,
  libraryTag,
  type CommunityAccess,
  type CommunityFocus,
  type CommunityKind,
  type ForumBan,
  type ForumChannel,
  type ForumChannelDetail,
  type ForumChannelFacets,
  type ForumJoinRequest,
  type ForumMemberPage,
  type ForumModLogPage,
  type ForumReference,
  type ForumRole,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { loginHref } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { ReferencePicker, useForum } from './forum-shared';
import { accentProps } from '../../lib/community-accent';

/* ---------- traits: type, tags, language, access ---------- */

export type CommunityMeta = {
  kind: CommunityKind;
  focus: CommunityFocus;
  tags: string[];
  language: (typeof communityLanguages)[number] | null;
  access: CommunityAccess;
  /** New password; empty keeps the current one. */
  password: string;
  references: ForumReference[];
};
export const emptyMeta: CommunityMeta = {
  kind: 'GENERAL',
  focus: 'SCREEN',
  tags: [],
  language: null,
  access: 'OPEN',
  password: '',
  references: [],
};
export const metaOf = (channel: ForumChannel): CommunityMeta => ({
  kind: channel.kind,
  focus: channel.focus,
  tags: channel.tags,
  language: channel.language,
  access: channel.access,
  password: '',
  references: channel.references,
});

const accessIcon = { OPEN: Globe2, PASSWORD: KeyRound, REQUEST: MailQuestion } as const;
export const focusIcon = { SCREEN: Clapperboard, BOOKS: BookOpen, BOTH: Library } as const;

/** Community tags: chips with Enter/comma, at most eight, lowercase like library tags. */
function CommunityTags({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState('');
  const add = (value: string) => {
    const parsed = libraryTag.safeParse(value);
    if (!parsed.success) return setProblem(value.trim() ? t('tags.invalid') : '');
    setProblem('');
    setDraft('');
    if (!tags.includes(parsed.data) && tags.length < COMMUNITY_TAGS_MAX)
      onChange([...tags, parsed.data]);
  };
  return (
    <div className="tag-editor">
      <ul className="tag-chips" aria-label={t('cm.tags')}>
        {tags.map((tag) => (
          <li key={tag} className="tag-chip">
            #{tag}
            <button
              type="button"
              aria-label={t('tags.removeOne', { tag })}
              onClick={() => onChange(tags.filter((item) => item !== tag))}
            >
              <X size={12} />
            </button>
          </li>
        ))}
        {tags.length < COMMUNITY_TAGS_MAX && (
          <li className="tag-input">
            <input
              type="text"
              value={draft}
              maxLength={40}
              placeholder={t('cm.tagsPlaceholder')}
              aria-label={t('cm.tags')}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                const value = event.target.value;
                if (value.endsWith(',')) add(value.slice(0, -1));
                else setDraft(value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  add(draft);
                } else if (event.key === 'Backspace' && !draft && tags.length)
                  onChange(tags.slice(0, -1));
              }}
              onBlur={() => draft && add(draft)}
            />
          </li>
        )}
      </ul>
      {problem ? (
        <p className="field-error">{problem}</p>
      ) : (
        <p className="field-hint">{t('cm.tagsHint')}</p>
      )}
    </div>
  );
}

/**
 * Type, tags, language, titles and access of a community. Access and password are only
 * editable for the owner (and app staff); `hasPassword` tells whether one is set already.
 */
export function CommunityMetaFields({
  value,
  onChange,
  canManage,
  hasPassword = false,
}: {
  value: CommunityMeta;
  onChange: (value: CommunityMeta) => void;
  canManage: boolean;
  hasPassword?: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <fieldset className="field">
        <legend className="field-label">{t('cm.focus')}</legend>
        <div className="focus-options">
          {communityFocuses.map((focus) => {
            const Icon = focusIcon[focus];
            return (
              <label
                key={focus}
                className={'focus-option' + (value.focus === focus ? ' is-on' : '')}
              >
                <input
                  type="radio"
                  name="community-focus"
                  value={focus}
                  checked={value.focus === focus}
                  onChange={() => onChange({ ...value, focus })}
                />
                <Icon size={17} aria-hidden="true" />
                <span>{t(('cm.focus.' + focus) as MessageKey)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="field">
        <span className="field-label">{t('cm.kind')}</span>
        <Select
          label={t('cm.kind')}
          value={value.kind}
          onValueChange={(kind) => onChange({ ...value, kind: kind as CommunityKind })}
          options={communityKinds.map((kind) => ({
            value: kind,
            label: t(('cm.kind.' + kind) as MessageKey),
          }))}
        />
        <p className="field-hint">{t(('cm.kindHint.' + value.kind) as MessageKey)}</p>
      </div>
      <div className="field">
        <span className="field-label">
          {t('cm.references')} <span className="muted">({t('forum.optional')})</span>
        </span>
        <ReferencePicker
          value={value.references}
          onChange={(references) => onChange({ ...value, references })}
          max={FORUM_REFERENCES_MAX}
        />
        <p className="field-hint">{t('cm.referencesHint')}</p>
      </div>
      <div className="field">
        <span className="field-label">
          {t('cm.tags')} <span className="muted">({t('forum.optional')})</span>
        </span>
        <CommunityTags tags={value.tags} onChange={(tags) => onChange({ ...value, tags })} />
      </div>
      <div className="field">
        <span className="field-label">{t('cm.language')}</span>
        <Select
          label={t('cm.language')}
          value={value.language ?? ''}
          onValueChange={(language) =>
            onChange({
              ...value,
              language: (language || null) as CommunityMeta['language'],
            })
          }
          options={[
            { value: '', label: t('cm.languageAny') },
            ...communityLanguages.map((code) => ({
              value: code,
              label: t(('cm.lang.' + code) as MessageKey),
            })),
          ]}
        />
      </div>
      <fieldset className="field" disabled={!canManage}>
        <legend className="field-label">{t('cm.access')}</legend>
        <div className="access-options">
          {communityAccessModes.map((mode) => {
            const Icon = accessIcon[mode];
            return (
              <label
                key={mode}
                className={'access-option' + (value.access === mode ? ' is-on' : '')}
              >
                <input
                  type="radio"
                  name="community-access"
                  value={mode}
                  checked={value.access === mode}
                  onChange={() => onChange({ ...value, access: mode })}
                />
                <Icon size={18} aria-hidden="true" />
                <span>
                  <strong>{t(('cm.access.' + mode) as MessageKey)}</strong>
                  <small>{t(('cm.accessHint.' + mode) as MessageKey)}</small>
                </span>
              </label>
            );
          })}
        </div>
        {!canManage && <p className="field-hint">{t('cm.accessOwnerOnly')}</p>}
        {canManage && value.access === 'PASSWORD' && (
          <label className="field">
            <span className="field-label">
              {hasPassword ? t('cm.passwordNew') : t('cm.password')}
            </span>
            <input
              type="password"
              autoComplete="new-password"
              value={value.password}
              minLength={4}
              maxLength={100}
              required={!hasPassword}
              onChange={(event) => onChange({ ...value, password: event.target.value })}
            />
            <span className="field-hint">
              {hasPassword ? t('cm.passwordKeep') : t('cm.passwordHint')}
            </span>
          </label>
        )}
      </fieldset>
    </>
  );
}

/** Small trait chips: type, access, language and tags (tags link to the filtered directory). */
export function CommunityBadges({
  channel,
  tags = true,
  max = 4,
}: {
  channel: ForumChannel;
  tags?: boolean;
  max?: number;
}) {
  const { t } = useI18n();
  const Icon = accessIcon[channel.access];
  const FocusIcon = focusIcon[channel.focus];
  return (
    <span className="community-badges">
      {channel.focus !== 'SCREEN' && (
        <span className="community-badge is-focus">
          <FocusIcon size={11} aria-hidden="true" />
          {t(('cm.focus.' + channel.focus) as MessageKey)}
        </span>
      )}
      {channel.kind !== 'GENERAL' && (
        <span className="community-badge">{t(('cm.kind.' + channel.kind) as MessageKey)}</span>
      )}
      {channel.access !== 'OPEN' && (
        <span
          className="community-badge is-closed"
          title={t(('cm.accessHint.' + channel.access) as MessageKey)}
        >
          <Icon size={11} aria-hidden="true" />
          {t(('cm.access.' + channel.access) as MessageKey)}
        </span>
      )}
      {channel.language && (
        <span className="community-badge">{channel.language.toUpperCase()}</span>
      )}
      {tags &&
        channel.tags.slice(0, max).map((tag) => (
          <Link
            key={tag}
            href={'/community/channels?tag=' + encodeURIComponent(tag)}
            className="community-badge is-tag"
          >
            #{tag}
          </Link>
        ))}
    </span>
  );
}

/* ---------- joining ---------- */

/** Join, leave, password prompt or join request, depending on the access mode. */
export function JoinControl({ channel }: { channel: ForumChannelDetail }) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'password' | 'request' | null>(null);
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const run = (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    void work()
      .then(() => {
        toast(done);
        setAsking(null);
        setPassword('');
        setMessage('');
      })
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(false));
  };
  if (!session.user)
    return (
      <Button asChild>
        <a href={loginHref('/community/c/' + channel.slug)}>{t('forum.join')}</a>
      </Button>
    );
  if (channel.role === 'OWNER')
    return (
      <span className="chip chip-soft">
        <ShieldCheck size={14} aria-hidden="true" /> {t('forum.ownerTag')}
      </span>
    );
  if (channel.ban)
    return (
      <span className="chip chip-soft is-banned">
        <Ban size={14} aria-hidden="true" /> {t('cm.youBanned')}
      </span>
    );
  if (channel.role !== null)
    return (
      <Button
        variant="danger"
        className="join-button is-on"
        disabled={busy}
        onClick={() =>
          run(() => send<void>('/channels/' + channel.slug + '/membership', 'DELETE'), t('cm.left'))
        }
      >
        <span className="join-label">{t('forum.joined')}</span>
        <span className="join-hover">{t('forum.leave')}</span>
      </Button>
    );
  if (channel.access === 'REQUEST' && channel.request === 'PENDING')
    return (
      <Button
        variant="secondary"
        className="join-button is-pending"
        disabled={busy}
        onClick={() =>
          run(
            () => send<void>('/channels/' + channel.slug + '/requests', 'DELETE'),
            t('cm.requestWithdrawn'),
          )
        }
      >
        <span className="join-label">
          <Clock3 size={15} aria-hidden="true" /> {t('cm.requested')}
        </span>
        <span className="join-hover">{t('cm.withdraw')}</span>
      </Button>
    );
  if (channel.access === 'REQUEST' && channel.request === 'DECLINED')
    return <span className="chip chip-soft">{t('cm.declined')}</span>;
  return (
    <>
      <Button
        disabled={busy}
        onClick={() =>
          channel.access === 'OPEN'
            ? run(
                () => send<void>('/channels/' + channel.slug + '/membership', 'PUT'),
                t('cm.joined'),
              )
            : setAsking(channel.access === 'PASSWORD' ? 'password' : 'request')
        }
      >
        {channel.access === 'OPEN' ? (
          t('forum.join')
        ) : channel.access === 'PASSWORD' ? (
          <>
            <KeyRound size={15} /> {t('forum.join')}
          </>
        ) : (
          <>
            <MailQuestion size={15} /> {t('cm.request')}
          </>
        )}
      </Button>
      <Dialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={asking === 'password' ? t('cm.passwordTitle') : t('cm.requestTitle')}
        description={
          asking === 'password'
            ? t('cm.passwordText', { name: channel.name })
            : t('cm.requestText', { name: channel.name })
        }
        size="sm"
        closeLabel={t('common.close')}
      >
        <form
          className="tag-new-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (asking === 'password')
              run(
                () => send<void>('/channels/' + channel.slug + '/membership', 'PUT', { password }),
                t('cm.joined'),
              );
            else
              run(
                () => send<void>('/channels/' + channel.slug + '/requests', 'POST', { message }),
                t('cm.requestSent'),
              );
          }}
        >
          {asking === 'password' ? (
            <label className="field">
              <span className="field-label">{t('cm.password')}</span>
              <input
                type="password"
                autoComplete="off"
                value={password}
                required
                maxLength={100}
                autoFocus
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
          ) : (
            <label className="field">
              <span className="field-label">
                {t('cm.requestMessage')} <span className="muted">({t('forum.optional')})</span>
              </span>
              <textarea
                value={message}
                rows={4}
                maxLength={500}
                autoFocus
                placeholder={t('cm.requestPlaceholder')}
                onChange={(event) => setMessage(event.target.value)}
              />
              <span className="field-hint counter">{message.length}/500</span>
            </label>
          )}
          <div className="button-row end">
            <Button type="button" variant="secondary" onClick={() => setAsking(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {asking === 'password' ? t('forum.join') : t('cm.requestSend')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** Shown instead of the feed of a closed community to non-members. */
export function LockedNotice({ channel }: { channel: ForumChannelDetail }) {
  const { t } = useI18n();
  return (
    <div className="panel locked-notice">
      <Lock size={22} aria-hidden="true" />
      <div>
        <h2>{t('cm.lockedTitle')}</h2>
        <p>{t(('cm.lockedText.' + channel.access) as MessageKey)}</p>
      </div>
    </div>
  );
}

/** Shown to people banned from the community, above the feed (if they may still read it). */
export function BannedNotice({ ban }: { ban: NonNullable<ForumChannelDetail['ban']> }) {
  const { t, f } = useI18n();
  return (
    <div className="panel locked-notice is-banned" role="status">
      <Ban size={22} aria-hidden="true" />
      <div>
        <h2>{t('cm.youBannedTitle')}</h2>
        <p>
          {ban.until
            ? t('cm.youBannedUntil', { date: f.dateTime(ban.until) ?? '' })
            : t('cm.youBannedForever')}
        </p>
        {ban.reason && <p>{t('cm.youBannedReason', { reason: ban.reason })}</p>}
      </div>
    </div>
  );
}

/* ---------- members and requests ---------- */

const banChoices = [...communityBanDays.map(String), 'permanent'] as const;

/** Moderators exclude someone for some days or for good, with an optional reason. */
export function BanDialog({
  slug,
  user,
  open,
  onOpenChange,
}: {
  slug: string;
  user: { username: string; displayName: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const [duration, setDuration] = useState('7');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('cm.banTitle', { name: user.displayName })}
      description={t('cm.banText')}
      size="sm"
      closeLabel={t('common.close')}
    >
      <form
        className="tag-new-form"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void send<void>('/channels/' + slug + '/bans/' + user.username, 'PUT', {
            days: duration === 'permanent' ? null : Number(duration),
            reason,
          })
            .then(() => {
              toast(t('cm.banned', { name: user.displayName }));
              setReason('');
              onOpenChange(false);
            })
            .catch((failure: unknown) => toast(error(failure), 'error'))
            .finally(() => setBusy(false));
        }}
      >
        <div className="field">
          <span className="field-label">{t('cm.banDuration')}</span>
          <Select
            label={t('cm.banDuration')}
            value={duration}
            onValueChange={setDuration}
            options={banChoices.map((value) => ({
              value,
              label: t(
                (value === 'permanent' ? 'cm.banForever' : 'cm.banFor' + value) as MessageKey,
              ),
            }))}
          />
        </div>
        <label className="field">
          <span className="field-label">
            {t('cm.banReason')} <span className="muted">({t('forum.optional')})</span>
          </span>
          <textarea
            value={reason}
            rows={3}
            maxLength={300}
            onChange={(event) => setReason(event.target.value)}
          />
          <span className="field-hint">{t('cm.banReasonHint')}</span>
        </label>
        <div className="button-row end">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="danger" disabled={busy}>
            <Ban size={15} /> {t('cm.ban')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Active bans with the option to lift them, plus banning by username (moderators only). */
function BanList({ channel }: { channel: ForumChannelDetail }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [target, setTarget] = useState<{ username: string; displayName: string } | null>(null);
  const query = useQuery({
    queryKey: ['forum', 'bans', channel.slug, session.user?.id ?? null],
    queryFn: () => api<{ items: ForumBan[] }>('/community/channels/' + channel.slug + '/bans'),
  });
  const lift = (ban: ForumBan) =>
    void send<void>('/channels/' + channel.slug + '/bans/' + ban.user.username, 'DELETE')
      .then(() => toast(t('cm.unbanned', { name: ban.user.displayName })))
      .catch((failure: unknown) => toast(error(failure), 'error'));
  const handle = username.trim().replace(/^@/, '').toLowerCase();
  return (
    <div className="member-panel">
      <form
        className="ban-by-name"
        onSubmit={(event) => {
          event.preventDefault();
          if (handle) setTarget({ username: handle, displayName: '@' + handle });
        }}
      >
        <label className="forum-search">
          <Ban size={15} aria-hidden="true" />
          <input
            value={username}
            maxLength={25}
            onChange={(event) => setUsername(event.target.value)}
            placeholder={t('cm.banUsername')}
            aria-label={t('cm.banUsername')}
            autoComplete="off"
          />
        </label>
        <Button type="submit" size="sm" variant="secondary" disabled={!handle}>
          {t('cm.ban')}
        </Button>
      </form>
      <p className="caption">{t('cm.banByName')}</p>
      {!query.data ? (
        <div className="skeleton skeleton-block" />
      ) : !query.data.items.length ? (
        <p className="muted small">{t('cm.noBans')}</p>
      ) : (
        <ul className="member-list">
          {query.data.items.map((ban) => (
            <li key={ban.user.username}>
              <Link href={'/u/' + ban.user.username} className="member-person">
                <Avatar name={ban.user.displayName} src={ban.user.avatarUrl} size="sm" />
                <span>
                  <strong>{ban.user.displayName}</strong>
                  <small>
                    @{ban.user.username} ·{' '}
                    {ban.until
                      ? t('cm.banUntil', { date: f.dateTime(ban.until) ?? '' })
                      : t('cm.banPermanent')}
                    {ban.by ? ' · ' + t('cm.banBy', { name: ban.by.displayName }) : ''}
                  </small>
                </span>
              </Link>
              {ban.reason && <p className="request-message">{ban.reason}</p>}
              <span className="member-actions">
                <Button size="sm" variant="secondary" onClick={() => lift(ban)}>
                  {t('cm.unban')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {target && (
        <BanDialog
          slug={channel.slug}
          user={target}
          open
          onOpenChange={(open) => {
            if (!open) {
              setTarget(null);
              setUsername('');
            }
          }}
        />
      )}
    </div>
  );
}

function roleLabel(role: ForumRole, t: (key: MessageKey) => string) {
  return role === 'OWNER' ? t('forum.ownerTag') : role === 'MODERATOR' ? t('forum.modTag') : null;
}

function MemberList({ channel }: { channel: ForumChannelDetail }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [banning, setBanning] = useState<{ username: string; displayName: string } | null>(null);
  const query = useQuery({
    queryKey: ['forum', 'members', channel.slug, page, q, session.user?.id ?? null],
    queryFn: () =>
      api<ForumMemberPage>(
        '/community/channels/' +
          channel.slug +
          '/members?' +
          new URLSearchParams({ page: String(page), ...(q ? { q } : {}) }),
      ),
    placeholderData: (previous) => previous,
  });
  const act = (work: () => Promise<unknown>, message: string) =>
    void work()
      .then(() => {
        toast(message);
        setConfirm(null);
      })
      .catch((failure: unknown) => toast(error(failure), 'error'));
  const isOwner = channel.canManage;
  return (
    <div className="member-panel">
      <label className="forum-search">
        <Users size={15} aria-hidden="true" />
        <input
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
            setPage(1);
          }}
          placeholder={t('cm.searchMembers')}
          aria-label={t('cm.searchMembers')}
        />
      </label>
      {!query.data ? (
        <div className="skeleton skeleton-block" />
      ) : !query.data.items.length ? (
        <p className="muted small">{t('cm.noMembers')}</p>
      ) : (
        <ul className="member-list">
          {query.data.items.map((member) => {
            const self = member.user.username === session.user?.username;
            const label = roleLabel(member.role, t);
            const removable =
              channel.canModerate &&
              !self &&
              member.role !== 'OWNER' &&
              (member.role === 'MEMBER' || isOwner);
            return (
              <li key={member.user.username}>
                <Link href={'/u/' + member.user.username} className="member-person">
                  <Avatar name={member.user.displayName} src={member.user.avatarUrl} size="sm" />
                  <span>
                    <strong>{member.user.displayName}</strong>
                    <small>
                      @{member.user.username} ·{' '}
                      {t('cm.since', { date: f.date(member.joinedAt.slice(0, 10)) ?? '' })}
                    </small>
                  </span>
                </Link>
                {label && <span className="chip chip-soft">{label}</span>}
                {confirm === member.user.username ? (
                  <span className="member-actions">
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        act(
                          () =>
                            send<void>(
                              '/channels/' + channel.slug + '/members/' + member.user.username,
                              'DELETE',
                            ),
                          t('cm.removed', { name: member.user.displayName }),
                        )
                      }
                    >
                      {t('cm.removeConfirm')}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setConfirm(null)}>
                      {t('common.cancel')}
                    </Button>
                  </span>
                ) : (
                  <span className="member-actions">
                    {isOwner && member.role !== 'OWNER' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          act(
                            () =>
                              send<void>(
                                '/channels/' + channel.slug + '/moderators/' + member.user.username,
                                'PUT',
                                { role: member.role === 'MODERATOR' ? 'MEMBER' : 'MODERATOR' },
                              ),
                            member.role === 'MODERATOR'
                              ? t('cm.demoted', { name: member.user.displayName })
                              : t('cm.promoted', { name: member.user.displayName }),
                          )
                        }
                      >
                        {member.role === 'MODERATOR' ? (
                          <>
                            <ShieldOff size={14} /> {t('cm.demote')}
                          </>
                        ) : (
                          <>
                            <ShieldCheck size={14} /> {t('cm.promote')}
                          </>
                        )}
                      </Button>
                    )}
                    {removable && (
                      <Button
                        size="sm"
                        variant="danger"
                        aria-label={t('cm.removeMember', { name: member.user.displayName })}
                        title={t('cm.removeMember', { name: member.user.displayName })}
                        onClick={() => setConfirm(member.user.username)}
                      >
                        <UserMinus size={14} />
                      </Button>
                    )}
                    {removable && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={t('cm.banMember', { name: member.user.displayName })}
                        title={t('cm.banMember', { name: member.user.displayName })}
                        onClick={() => setBanning(member.user)}
                      >
                        <Ban size={14} />
                      </Button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {query.data && (page > 1 || query.data.hasMore) && (
        <div className="button-row end">
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            {t('common.back')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!query.data.hasMore}
            onClick={() => setPage(page + 1)}
          >
            {t('common.next')}
          </Button>
        </div>
      )}
      {banning && (
        <BanDialog
          slug={channel.slug}
          user={banning}
          open
          onOpenChange={(open) => !open && setBanning(null)}
        />
      )}
    </div>
  );
}

function RequestList({ channel }: { channel: ForumChannelDetail }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['forum', 'requests', channel.slug, session.user?.id ?? null],
    queryFn: () =>
      api<{ items: ForumJoinRequest[] }>('/community/channels/' + channel.slug + '/requests'),
  });
  const decide = (request: ForumJoinRequest, accept: boolean) =>
    void send<void>('/channels/' + channel.slug + '/requests/' + request.user.username, 'POST', {
      accept,
    })
      .then(() =>
        toast(
          accept
            ? t('cm.accepted', { name: request.user.displayName })
            : t('cm.declinedToast', { name: request.user.displayName }),
        ),
      )
      .catch((failure: unknown) => toast(error(failure), 'error'));
  if (!query.data) return <div className="skeleton skeleton-block" />;
  if (!query.data.items.length) return <p className="muted small">{t('cm.noRequests')}</p>;
  return (
    <ul className="member-list request-list">
      {query.data.items.map((request) => (
        <li key={request.user.username}>
          <Link href={'/u/' + request.user.username} className="member-person">
            <Avatar name={request.user.displayName} src={request.user.avatarUrl} size="sm" />
            <span>
              <strong>{request.user.displayName}</strong>
              <small>
                @{request.user.username} · {f.relative(request.createdAt)}
              </small>
            </span>
          </Link>
          {request.message && <p className="request-message">{request.message}</p>}
          <span className="member-actions">
            <Button size="sm" onClick={() => decide(request, true)}>
              <Check size={14} /> {t('cm.accept')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => decide(request, false)}>
              {t('cm.decline')}
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What moderators did, newest first (moderators only). */
function ModLog({ channel }: { channel: ForumChannelDetail }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['forum', 'modlog', channel.slug, page, session.user?.id ?? null],
    queryFn: () =>
      api<ForumModLogPage>('/community/channels/' + channel.slug + '/log?page=' + page),
    placeholderData: (previous) => previous,
  });
  if (query.error) return <p className="muted small">{t('cm.logError')}</p>;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  if (!query.data.items.length) return <p className="muted small">{t('cm.logEmpty')}</p>;
  return (
    <div className="member-panel">
      <ol className="mod-log">
        {query.data.items.map((entry) => {
          const detail =
            entry.action === 'role'
              ? t(entry.detail === 'MODERATOR' ? 'forum.modTag' : 'cm.logMember')
              : entry.action === 'access'
                ? t(('cm.access.' + entry.detail.split(' ')[0]) as MessageKey)
                : entry.action === 'member_banned'
                  ? t(
                      (entry.detail === 'permanent'
                        ? 'cm.banForever'
                        : 'cm.banFor' + entry.detail) as MessageKey,
                    )
                  : entry.action === 'settings'
                    ? entry.detail
                        .split(/,\s*/)
                        .filter(Boolean)
                        .map((field) => t(('cm.field.' + field) as MessageKey))
                        .join(', ')
                    : '';
          return (
            <li key={entry.id}>
              <span className="mod-log-actor">
                {entry.actor ? (
                  <Avatar name={entry.actor.displayName} src={entry.actor.avatarUrl} size="xs" />
                ) : null}
                <strong>{entry.actor?.displayName ?? t('cm.logGone')}</strong>
              </span>
              <span className="mod-log-text">
                {t(('cm.log.' + entry.action) as MessageKey)}
                {entry.target && (
                  <>
                    {' '}
                    <Link href={'/u/' + entry.target.username}>{entry.target.displayName}</Link>
                  </>
                )}
                {entry.post && (
                  <>
                    {' · '}
                    <Link
                      href={
                        '/community/c/' +
                        channel.slug +
                        '/' +
                        entry.post.id +
                        (entry.commentId ? '?comment=' + entry.commentId : '')
                      }
                    >
                      {entry.post.title}
                    </Link>
                  </>
                )}
                {detail && <span className="muted"> · {detail}</span>}
              </span>
              <time dateTime={entry.createdAt} title={f.dateTime(entry.createdAt) ?? ''}>
                {f.relative(entry.createdAt)}
              </time>
            </li>
          );
        })}
      </ol>
      {(page > 1 || query.data.hasMore) && (
        <div className="button-row end">
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            {t('common.back')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!query.data.hasMore}
            onClick={() => setPage(page + 1)}
          >
            {t('common.next')}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Members dialog: everyone who may read the community sees the list; moderation removes
 * members and answers join requests, the owner also appoints moderators.
 */
export function MembersButton({
  channel,
  initialTab,
}: {
  channel: ForumChannelDetail;
  initialTab?: 'members' | 'requests' | 'bans' | 'log';
}) {
  const { t, tp } = useI18n();
  const [open, setOpen] = useState(!!initialTab);
  const [tab, setTab] = useState<'members' | 'requests' | 'bans' | 'log'>(initialTab ?? 'members');
  const requests = channel.canModerate && channel.access === 'REQUEST';
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Users size={15} /> {t('cm.members')}
        {requests && !!channel.openRequests && (
          <span className="count-badge" aria-label={tp('cm.openRequests', channel.openRequests)}>
            {channel.openRequests}
          </span>
        )}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('cm.membersTitle', { name: channel.name })}
        size="lg"
        closeLabel={t('common.close')}
      >
        {channel.canModerate && (
          <div className="segmented member-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'members'}
              aria-pressed={tab === 'members'}
              onClick={() => setTab('members')}
            >
              {t('cm.members')}
            </button>
            {requests && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'requests'}
                aria-pressed={tab === 'requests'}
                onClick={() => setTab('requests')}
              >
                {tp('cm.openRequests', channel.openRequests ?? 0)}
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'bans'}
              aria-pressed={tab === 'bans'}
              onClick={() => setTab('bans')}
            >
              {t('cm.bansTab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'log'}
              aria-pressed={tab === 'log'}
              onClick={() => setTab('log')}
            >
              {t('cm.logTab')}
            </button>
          </div>
        )}
        {channel.canModerate && (tab === 'members' || tab === 'requests') && (
          <p className="caption">{t('cm.modHint')}</p>
        )}
        {channel.canModerate && tab === 'log' ? (
          <ModLog channel={channel} />
        ) : channel.canModerate && tab === 'bans' ? (
          <BanList channel={channel} />
        ) : requests && tab === 'requests' ? (
          <RequestList channel={channel} />
        ) : (
          <MemberList channel={channel} />
        )}
      </Dialog>
    </>
  );
}

/* ---------- directory filters ---------- */

export type DirectoryFilters = {
  kind: string;
  tag: string;
  access: string;
  language: string;
  size: string;
  media: string;
  book: string;
  focus: string;
};

/** Left filter column of the community directory (a dialog on small screens). */
export function DirectoryFilterControls({
  filters,
  facets,
  update,
  idPrefix,
}: {
  filters: DirectoryFilters;
  facets: ForumChannelFacets | undefined;
  update: (next: Partial<DirectoryFilters>) => void;
  idPrefix: string;
}) {
  const { t } = useI18n();
  const count = (kind: string) => facets?.kinds.find((item) => item.kind === kind)?.count ?? 0;
  return (
    <>
      <fieldset className="side-group">
        <legend>{t('cm.focus')}</legend>
        <div className="side-lists directory-kinds">
          <button
            type="button"
            aria-current={!filters.focus ? 'true' : undefined}
            onClick={() => update({ focus: '' })}
          >
            <span>{t('common.all')}</span>
          </button>
          {(
            [
              ['screen', 'SCREEN'],
              ['books', 'BOOKS'],
            ] as const
          ).map(([value, focus]) => {
            const Icon = focusIcon[focus];
            return (
              <button
                key={value}
                type="button"
                aria-current={filters.focus === value ? 'true' : undefined}
                onClick={() => update({ focus: filters.focus === value ? '' : value })}
              >
                <span className="directory-focus">
                  <Icon size={15} aria-hidden="true" />
                  {t(('cm.focus.' + focus) as MessageKey)}
                </span>
                <span className="count">{facets?.focus[value] ?? 0}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="side-group">
        <legend>{t('cm.kind')}</legend>
        <div className="side-lists directory-kinds">
          <button
            type="button"
            aria-current={!filters.kind ? 'true' : undefined}
            onClick={() => update({ kind: '' })}
          >
            <span>{t('common.all')}</span>
          </button>
          {communityKinds.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-current={filters.kind === kind ? 'true' : undefined}
              onClick={() => update({ kind: filters.kind === kind ? '' : kind })}
            >
              <span>{t(('cm.kind.' + kind) as MessageKey)}</span>
              <span className="count">{count(kind)}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="side-group">
        <legend>{t('cm.access')}</legend>
        <div className="segmented" role="group">
          {(
            [
              ['', 'common.all'],
              ['open', 'cm.filterOpen'],
              ['closed', 'cm.filterClosed'],
            ] as const
          ).map(([value, key]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filters.access === value}
              onClick={() => update({ access: value })}
            >
              {t(key)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="side-group">
        <label htmlFor={idPrefix + '-language'} className="side-label">
          {t('cm.language')}
        </label>
        <Select
          id={idPrefix + '-language'}
          value={filters.language}
          onValueChange={(language) => update({ language })}
        >
          <option value="">{t('common.all')}</option>
          {communityLanguages.map((code) => (
            <option key={code} value={code}>
              {t(('cm.lang.' + code) as MessageKey)}
              {facets
                ? ' (' + (facets.languages.find((item) => item.language === code)?.count ?? 0) + ')'
                : ''}
            </option>
          ))}
        </Select>
      </div>
      <div className="side-group">
        <label htmlFor={idPrefix + '-size'} className="side-label">
          {t('cm.size')}
        </label>
        <Select
          id={idPrefix + '-size'}
          value={filters.size}
          onValueChange={(size) => update({ size })}
        >
          <option value="">{t('common.all')}</option>
          <option value="small">{t('cm.sizeSmall')}</option>
          <option value="medium">{t('cm.sizeMedium')}</option>
          <option value="large">{t('cm.sizeLarge')}</option>
        </Select>
      </div>
      {!!facets?.tags.length && (
        <div className="side-group">
          <p className="side-label">{t('cm.tags')}</p>
          <div className="directory-tags">
            {facets.tags.slice(0, 24).map((tag) => (
              <button
                key={tag.name}
                type="button"
                className={'community-badge is-tag' + (filters.tag === tag.name ? ' is-on' : '')}
                aria-pressed={filters.tag === tag.name}
                onClick={() => update({ tag: filters.tag === tag.name ? '' : tag.name })}
              >
                <Hash size={11} aria-hidden="true" />
                {tag.name} <span className="muted">{tag.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- on title pages ---------- */

/** Communities about a title or a book, with a link to the filtered directory. */
export function MediaCommunities({
  mediaId,
  bookId,
  title,
}: {
  mediaId?: string;
  bookId?: string;
  title: string;
}) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const filter: Record<string, string> = mediaId ? { media: mediaId } : { book: bookId ?? '' };
  const query = useQuery({
    queryKey: ['forum', 'channels', filter, session.user?.id ?? null],
    queryFn: () =>
      api<{ items: ForumChannel[]; hasMore: boolean }>(
        '/community/channels?' + new URLSearchParams({ ...filter, sort: 'popular' }),
      ),
  });
  const items = query.data?.items.slice(0, 4) ?? [];
  // Book pages invite to found the first community; title pages stay quiet.
  if (query.data && !items.length && !bookId) return null;
  return (
    <section className="detail-section media-communities" aria-labelledby="media-communities-title">
      <div className="section-head">
        <h2 id="media-communities-title">
          <Users size={18} aria-hidden="true" /> {t('cm.aboutTitle', { title })}
        </h2>
        {items.length > 0 ? (
          <Link
            href={'/community/channels?' + new URLSearchParams(filter)}
            className="section-link"
          >
            {t('cm.allAboutTitle')}
          </Link>
        ) : (
          bookId && (
            <Button asChild size="sm" variant="secondary">
              <Link href={'/community/create?book=' + bookId}>
                <Users size={15} /> {t('forum.newChannel')}
              </Link>
            </Button>
          )
        )}
      </div>
      {!query.data ? (
        <div className="skeleton discussion-skeleton" />
      ) : !items.length ? (
        <p className="muted small">{t('cm.noBookCommunity')}</p>
      ) : (
        <ul className="media-community-list">
          {items.map((channel) => (
            <li key={channel.slug} {...accentProps(channel.accent)}>
              <Link href={'/community/c/' + channel.slug} className="media-community">
                <strong>c/{channel.slug}</strong>
                <span>{channel.name}</span>
                <small>{tp('forum.members', channel.memberCount)}</small>
                <CommunityBadges channel={channel} max={2} tags={false} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Wrapper that renders children only when the channel's feed may be shown. */
export function ChannelFeedGate({
  channel,
  children,
}: {
  channel: ForumChannelDetail;
  children: ReactNode;
}) {
  return (
    <>
      {channel.ban && <BannedNotice ban={channel.ban} />}
      {channel.locked ? <LockedNotice channel={channel} /> : children}
    </>
  );
}
