'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  type FriendItem,
  type PartyVote,
  type WatchPartyItem,
  type WatchPartyPage,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';

export function useParties(scope: 'upcoming' | 'past' = 'upcoming', media?: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['parties', session.user?.id ?? null, scope, media ?? 'all'],
    enabled: !!session.user,
    queryFn: () =>
      api<WatchPartyPage>(
        '/parties?' + new URLSearchParams({ scope, ...(media ? { media } : {}) }),
      ),
  });
}

export function useFriendUsers() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['friends', session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () => api<{ items: FriendItem[] }>('/me/friends'),
    select: (data) =>
      data.items.filter((item) => item.state === 'FRIENDS').map((item) => item.user),
  });
}

/** Every write refreshes invitations and the own calendar. */
export function usePartyActions() {
  const { session } = useSession();
  const client = useQueryClient();
  return useMemo(() => {
    const send = async (path: string, method: string, body: unknown) => {
      const result = await api<WatchPartyItem>(
        '/parties' + path,
        { method, body: JSON.stringify(body) },
        session.csrfToken,
      );
      await Promise.all(
        ['parties', 'cal-mine'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
      return result;
    };
    return {
      create: (body: Record<string, unknown>) => send('', 'POST', body),
      update: (id: string, body: Record<string, unknown>) => send('/' + id, 'PATCH', body),
      respond: (
        id: string,
        body: {
          response?: string;
          proposedAt?: string | null;
          votes?: Record<string, PartyVote>;
          addOption?: string;
        },
      ) => send('/' + id + '/response', 'POST', body),
      mail: (id: string, invites: { name: string; email: string }[]) =>
        send('/' + id + '/mail', 'POST', { invites }),
      /** Signed in on an invitation link: join (or move an answer by name) to the account. */
      join: (body: {
        token: string;
        response?: string;
        votes?: Record<string, PartyVote>;
        addOption?: string;
      }) => send('/join', 'POST', body),
      linkInvitee: (id: string, invitee: string, username: string) =>
        send('/' + id + '/invitees/' + invitee + '/account', 'POST', { username }),
      cancel: (id: string) => send('/' + id + '/cancel', 'POST', {}),
    };
  }, [session.csrfToken, client]);
}

/** Asks the host before fixing a poll date and turns the votes for it into answers. */
export function useFixDate() {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const toast = useToast();
  return async (party: WatchPartyItem, at: string) => {
    if (!(await confirm({ message: t('party.pollFixQuestion'), action: t('party.pollFix') })))
      return;
    try {
      await actions.update(party.id, { startsAt: at });
      toast(t('party.pollFixed'));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
}

/** Guest: vote on one poll date. */
export function useVote() {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const toast = useToast();
  return async (party: WatchPartyItem, optionId: string, vote: PartyVote) => {
    try {
      await actions.respond(party.id, { votes: { [optionId]: vote } });
      toast(t('party.voted'));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
}

/** Asks before calling a night off; guests are told. */
export function useCancelParty() {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const toast = useToast();
  return async (party: WatchPartyItem) => {
    if (!(await confirm({ message: t('party.cancelQuestion'), action: t('party.cancel') }))) return;
    try {
      await actions.cancel(party.id);
      toast(t('party.cancelledToast'));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
}
