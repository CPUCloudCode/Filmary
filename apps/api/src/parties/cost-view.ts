import type {
  PartyCostItem,
  PartyCostPerson,
  PartyCostState,
  PartyCosts,
  PartyInviteCosts,
  PartyResponse,
  UserRef,
} from '@taleshelf/contracts';

/** What the views below need of a stored watch night. */
interface CostRow {
  id: string;
  payerId: string | null;
  kind: string;
  label: string;
  amount: number;
  debtorUserId: string | null;
  debtorInviteeId: string | null;
  debtorName: string | null;
  reportedAt: Date | null;
  paidAt: Date | null;
}
interface PayerRow {
  userId: string;
  note: string;
  remindedAt: Date | null;
}
export interface CostParty {
  hostId: string;
  kind: string;
  currency: string;
  guestNames: string[];
  invitees: { id: string; name: string; response: string }[];
  costs: CostRow[];
  payers: PayerRow[];
}
export interface CostGuest {
  userId: string;
  response: string;
  user: UserRef;
}
/** One reminder per payer and day (with some slack for "the same time tomorrow"). */
export const REMIND_MS = 20 * 3600_000;

/** Free entries and the payer's own are settled from the start. */
export function costState(cost: CostRow): PartyCostState {
  if (cost.paidAt || cost.amount === 0 || cost.debtorUserId === cost.payerId) return 'PAID';
  return cost.reportedAt ? 'REPORTED' : 'OPEN';
}
const item = (cost: CostRow, payer: string): PartyCostItem => ({
  id: cost.id,
  payer,
  kind: cost.kind === 'EXTRA' ? 'EXTRA' : 'TICKET',
  label: cost.label,
  amount: cost.amount,
  state: costState(cost),
});
export const mayManage = (party: CostParty, userId: string) =>
  party.hostId === userId || party.payers.some((payer) => payer.userId === userId);

/**
 * Tickets and costs as one account sees them: the host and the payers see everybody (names, what
 * is open), a guest only their own share and whom they owe it to. `guests` are the account
 * guests the viewer may see at all.
 */
export function costsView(
  party: CostParty,
  host: UserRef,
  guests: CostGuest[],
  viewerId: string,
): PartyCosts | null {
  if (party.kind !== 'CINEMA' && !party.costs.length) return null;
  const users = new Map([
    [party.hostId, host] as const,
    ...guests.map((guest) => [guest.userId, guest.user] as const),
  ]);
  const canManage = mayManage(party, viewerId);
  const entries = (match: (cost: CostRow) => boolean) => {
    const own = party.costs.filter(match);
    const items = own.flatMap((cost) => {
      const payer = cost.payerId ? users.get(cost.payerId) : undefined;
      return payer ? [item(cost, payer.username)] : [];
    });
    return {
      items,
      own:
        own.some((cost) => cost.kind === 'OWN') && !items.some((entry) => entry.kind === 'TICKET'),
    };
  };
  const account = (userId: string, user: UserRef, response: string | null): PartyCostPerson => ({
    key: 'u:' + user.username,
    name: user.displayName,
    avatarUrl: user.avatarUrl,
    me: userId === viewerId,
    response: response as PartyResponse | null,
    ...entries((cost) => cost.debtorUserId === userId),
  });
  const people = [
    account(party.hostId, host, null),
    ...guests.map((guest) => account(guest.userId, guest.user, guest.response)),
    ...party.invitees.map((invitee) => ({
      key: 'i:' + invitee.id,
      name: invitee.name,
      avatarUrl: null,
      me: false,
      response: invitee.response as PartyResponse,
      ...entries((cost) => cost.debtorInviteeId === invitee.id),
    })),
    ...party.guestNames.map((name) => ({
      key: 'n:' + name,
      name,
      avatarUrl: null,
      me: false,
      response: 'YES' as const,
      ...entries((cost) => cost.debtorName === name),
    })),
  ].filter((person) => canManage || person.me);
  const owed = new Set(
    party.costs.filter((cost) => cost.debtorUserId === viewerId).map((cost) => cost.payerId),
  );
  const rows = new Map(party.payers.map((payer) => [payer.userId, payer]));
  const payers = [party.hostId, ...party.payers.map((payer) => payer.userId)]
    .filter((id, index, all) => all.indexOf(id) === index)
    .flatMap((id) => {
      const user = users.get(id);
      if (!user || (!canManage && !owed.has(id))) return [];
      const visible = id === viewerId || owed.has(id);
      return [{ user, note: visible ? (rows.get(id)?.note ?? '') : '' }];
    });
  const reminded = rows.get(viewerId)?.remindedAt;
  return {
    currency: party.currency,
    canManage,
    payers,
    people,
    reminded: !!reminded && reminded.getTime() > Date.now() - REMIND_MS,
  };
}

/** The own share of someone without an account, on their personal link. */
export function inviteCostsView(
  party: CostParty,
  users: Map<string, UserRef>,
  inviteeId: string,
): PartyInviteCosts | null {
  const rows = party.costs.filter((cost) => cost.debtorInviteeId === inviteeId);
  if (party.kind !== 'CINEMA' && !rows.length) return null;
  const ids = [...new Set(rows.flatMap((cost) => (cost.payerId ? [cost.payerId] : [])))].filter(
    (id) => users.has(id),
  );
  const items = rows.flatMap((cost) => {
    const index = cost.payerId ? ids.indexOf(cost.payerId) : -1;
    return index < 0 ? [] : [item(cost, String(index))];
  });
  return {
    currency: party.currency,
    own: rows.some((cost) => cost.kind === 'OWN') && !items.some((row) => row.kind === 'TICKET'),
    payers: ids.map((id, index) => ({
      key: String(index),
      name: users.get(id)!.displayName,
      avatarUrl: users.get(id)!.avatarUrl,
      note: party.payers.find((payer) => payer.userId === id)?.note ?? '',
    })),
    items,
  };
}
