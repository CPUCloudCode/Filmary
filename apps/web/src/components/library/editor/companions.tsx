'use client';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { UserRound, Users, X } from 'lucide-react';
import {
  COMPANIONS_MAX,
  companionName,
  type FriendItem,
  type LibraryEntry,
  type LibraryFacets,
  type UserRef,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../../i18n';
import { Avatar } from '../../shared/media/media';
import { useSession } from '../../shell/providers';

type Companions = LibraryEntry['companions'];

/** Own accepted friends for the picker. */
function useFriends() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['friends', session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () => api<{ items: FriendItem[] }>('/me/friends'),
    select: (data) =>
      data.items.filter((item) => item.state === 'FRIENDS').map((item) => item.user),
  });
}

/** Whether an own viewing or entry names anyone who watched along. */
export const hasCompanions = (item: { companions?: Companions }) =>
  !!item.companions && (item.companions.friends.length > 0 || item.companions.names.length > 0);

/** Short private marker on own rows: "with Lisa, Tom +2". */
export function CompanionBadge({ companions }: { companions: Companions }) {
  const { t } = useI18n();
  const names = [...companions.friends.map((friend) => friend.displayName), ...companions.names];
  if (!names.length) return null;
  const shown = names.slice(0, 2).join(', ');
  return (
    <span className="plan-badge is-with" title={t('with.badgeTitle', { names: names.join(', ') })}>
      <Users size={11} aria-hidden="true" />
      {t('with.badge', { names: shown })}
      {names.length > 2 ? ' +' + (names.length - 2) : ''}
    </span>
  );
}

/**
 * Friends and free names to watch a title with. Friends come from the own friend list (with
 * avatar); anything else becomes a free name. Every change is saved by the caller.
 */
export function CompanionEditor({
  value,
  onChange: change,
  hint,
  id = 'companion-suggestions',
}: {
  value: Companions;
  /** `profiles` resolves the chosen usernames, for callers that keep a local draft. */
  onChange: (next: { friends: string[]; names: string[] }, profiles: UserRef[]) => void;
  /** Replaces the default "only visible to you" hint (e.g. for invitations). */
  hint?: string;
  /** Id of the suggestion list; unique when several editors can be open at once. */
  id?: string;
}) {
  const { t } = useI18n();
  const friends = useFriends();
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const chosen = new Set(value.friends.map((friend) => friend.username));
  const term = draft.trim().toLocaleLowerCase();
  const matches = useMemo(
    () =>
      (friends.data ?? [])
        .filter((friend) => !chosen.has(friend.username))
        .filter(
          (friend) =>
            !term ||
            friend.displayName.toLocaleLowerCase().includes(term) ||
            friend.username.includes(term),
        )
        .slice(0, 6),
    [friends.data, term, value.friends],
  );
  const total = value.friends.length + value.names.length;
  const full = value.friends.length >= COMPANIONS_MAX && value.names.length >= COMPANIONS_MAX;
  const known = new Map(
    [...value.friends, ...(friends.data ?? [])].map((friend) => [friend.username, friend]),
  );
  const onChange = (next: { friends: string[]; names: string[] }) =>
    change(
      next,
      next.friends.flatMap((username) => known.get(username) ?? []),
    );
  const current = {
    friends: value.friends.map((friend) => friend.username),
    names: value.names,
  };
  const addFriend = (friend: UserRef) => {
    if (value.friends.length >= COMPANIONS_MAX) return;
    onChange({ ...current, friends: [...current.friends, friend.username] });
    setDraft('');
  };
  const addName = (raw: string) => {
    const parsed = companionName.safeParse(raw);
    if (!parsed.success || value.names.length >= COMPANIONS_MAX) return;
    const name = parsed.data;
    if (value.names.some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase()))
      return setDraft('');
    onChange({ ...current, names: [...current.names, name] });
    setDraft('');
  };
  const submit = () => {
    // An exact friend match wins over a free name.
    const exact = matches.find(
      (friend) => friend.displayName.toLocaleLowerCase() === term || friend.username === term,
    );
    if (exact) addFriend(exact);
    else if (draft.trim()) addName(draft);
  };
  return (
    <div className="companion-editor">
      <ul className="tag-chips companion-chips" aria-label={t('with.title')}>
        {value.friends.map((friend) => (
          <li key={'u' + friend.username} className="tag-chip companion-chip is-friend">
            <Avatar name={friend.displayName} src={friend.avatarUrl} size="xs" />
            {friend.displayName}
            <button
              type="button"
              aria-label={t('with.remove', { name: friend.displayName })}
              onClick={() =>
                onChange({
                  ...current,
                  friends: current.friends.filter((item) => item !== friend.username),
                })
              }
            >
              <X size={12} />
            </button>
          </li>
        ))}
        {value.names.map((name) => (
          <li key={'n' + name} className="tag-chip companion-chip">
            <UserRound size={13} aria-hidden="true" />
            {name}
            <button
              type="button"
              aria-label={t('with.remove', { name })}
              onClick={() =>
                onChange({ ...current, names: current.names.filter((item) => item !== name) })
              }
            >
              <X size={12} />
            </button>
          </li>
        ))}
        {!full && (
          <li className="tag-input companion-input">
            <input
              type="text"
              role="combobox"
              aria-expanded={open && matches.length > 0}
              aria-controls={id}
              aria-autocomplete="list"
              value={draft}
              maxLength={40}
              placeholder={total ? t('with.addMore') : t('with.placeholder')}
              aria-label={t('with.add')}
              onFocus={() => setOpen(true)}
              onBlur={() => window.setTimeout(() => setOpen(false), 150)}
              onChange={(event) => {
                setOpen(true);
                const next = event.target.value;
                if (next.endsWith(',')) addName(next.slice(0, -1));
                else setDraft(next);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submit();
                } else if (event.key === 'Backspace' && !draft) {
                  if (value.names.length)
                    onChange({ ...current, names: current.names.slice(0, -1) });
                  else if (value.friends.length)
                    onChange({ ...current, friends: current.friends.slice(0, -1) });
                }
              }}
            />
            {open && matches.length > 0 && (
              <ul id={id} className="companion-suggestions" role="listbox">
                {matches.map((friend) => (
                  <li key={friend.username} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => addFriend(friend)}
                    >
                      <Avatar name={friend.displayName} src={friend.avatarUrl} size="xs" />
                      <span>{friend.displayName}</span>
                      <small>@{friend.username}</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )}
      </ul>
      <p className="field-hint">
        {friends.data && !friends.data.length ? t('with.hintNoFriends') : (hint ?? t('with.hint'))}
      </p>
    </div>
  );
}

/** Sidebar section of the own library: titles to watch with someone. */
export function CompanionNav({
  companions,
  current,
  onSelect,
}: {
  companions: LibraryFacets['companions'];
  current: string;
  onSelect: (value: string) => void;
}) {
  const { t } = useI18n();
  if (!companions.length && !current) return null;
  return (
    <nav className="side-lists tag-nav companion-nav" aria-label={t('with.nav')}>
      <p className="side-label">{t('with.nav')}</p>
      {companions.slice(0, 12).map((item) => (
        <button
          key={item.value}
          type="button"
          aria-current={current === item.value ? 'true' : undefined}
          onClick={() => onSelect(current === item.value ? '' : item.value)}
        >
          <span>
            {item.value.startsWith('@') ? (
              <Avatar name={item.label} src={item.avatarUrl} size="xs" />
            ) : (
              <UserRound size={13} aria-hidden="true" />
            )}
            {item.label}
          </span>
          <span className="count">{item.count}</span>
        </button>
      ))}
    </nav>
  );
}
