import { z } from 'zod';
import type { UserRef } from './index.js';

/**
 * Shared lists: the owner of a custom list invites friends, who add and remove titles once
 * they accept. Only the owner renames, changes the visibility, deletes or manages members.
 */
export const LIST_MEMBERS_MAX = 20;
/** Lists of other people one can join. */
export const SHARED_LISTS_PER_USER_MAX = 50;

const username = z.string().regex(/^[a-z][a-z0-9_]{2,23}$/);
export const listInviteInput = z
  .object({
    usernames: z
      .array(username)
      .min(1)
      .max(LIST_MEMBERS_MAX)
      .transform((list) => [...new Set(list)]),
  })
  .strict();

/** How a list is shared, as the viewer sees it; null for a list nobody else is on. */
export interface CustomListShare {
  owner: UserRef;
  /** The viewer owns the list. */
  mine: boolean;
  /** Joined members, without the owner. */
  members: number;
}
export interface CustomListMemberItem {
  user: UserRef;
  /** False while the invitation is open. */
  joined: boolean;
}
/** An open invitation to someone else's list. */
export interface CustomListInvite {
  list: { id: string; name: string; count: number };
  owner: UserRef;
  invitedAt: string;
}
