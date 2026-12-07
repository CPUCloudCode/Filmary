import { z } from 'zod';

export const staffRoles = [
  'ADMIN',
  'DEVELOPER',
  'SUPPORT',
  'MODERATOR',
  'COMMUNITY_EXPERT',
  'EDITOR',
] as const;
export type StaffRole = (typeof staffRoles)[number];
export function effectiveStaffRoles(appRoles: readonly string[], realmRoles: readonly string[]) {
  return staffRoles.filter(
    (role) =>
      appRoles.includes(role) ||
      ((role === 'ADMIN' || role === 'MODERATOR') && realmRoles.includes(role.toLowerCase())),
  );
}
export const staffRoleLabels: Record<StaffRole | 'OWNER', string> = {
  OWNER: 'Admin',
  ADMIN: 'Admin',
  DEVELOPER: 'Developer',
  SUPPORT: 'Support',
  MODERATOR: 'Moderator',
  COMMUNITY_EXPERT: 'Community Expert',
  EDITOR: 'Redaktion',
};
export const staffPermissions = [
  'tickets',
  'reports',
  'community',
  'ideas',
  'content',
  'roadmap',
  'team',
  'audit',
] as const;
export type StaffPermission = (typeof staffPermissions)[number];
const grants: Record<StaffRole, readonly StaffPermission[]> = {
  ADMIN: staffPermissions,
  DEVELOPER: ['tickets', 'ideas', 'roadmap'],
  SUPPORT: ['tickets', 'ideas'],
  MODERATOR: ['reports', 'community'],
  COMMUNITY_EXPERT: ['community'],
  EDITOR: ['content', 'roadmap', 'ideas'],
};
export function permissionsFor(roles: readonly string[], owner = false): StaffPermission[] {
  if (owner) return [...staffPermissions];
  return [
    ...new Set(
      roles.flatMap((role) => (Object.hasOwn(grants, role) ? grants[role as StaffRole] : [])),
    ),
  ];
}
export const ticketStatuses = [
  'OPEN',
  'TRIAGED',
  'IN_PROGRESS',
  'WAITING',
  'RESOLVED',
  'CLOSED',
] as const;
export const ticketPriorities = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export const ideaStatuses = ['REVIEW', 'ACCEPTED', 'DEVELOPING', 'LIVE', 'DECLINED'] as const;
export type IdeaStatus = (typeof ideaStatuses)[number];
export const ideaStatusLabels: Record<IdeaStatus, string> = {
  REVIEW: 'Wird geprüft',
  ACCEPTED: 'Wird übernommen',
  DEVELOPING: 'In Entwicklung',
  LIVE: 'Veröffentlicht',
  DECLINED: 'Nicht geplant',
};
/** The public path an idea takes; DECLINED leaves it. */
export const ideaProgress = ['REVIEW', 'ACCEPTED', 'DEVELOPING', 'LIVE'] as const;
export const ideaStatusDescriptions: Record<IdeaStatus, string> = {
  REVIEW: 'Das Team sieht sich den Vorschlag an.',
  ACCEPTED: 'Der Vorschlag ist angenommen und eingeplant.',
  DEVELOPING: 'Wir arbeiten gerade daran.',
  LIVE: 'Die Umsetzung ist in Filmary verfügbar.',
  DECLINED: 'Derzeit nicht geplant. Die Begründung steht in der Antwort des Teams.',
};
export const ticketStatusLabels: Record<(typeof ticketStatuses)[number], string> = {
  OPEN: 'Offen',
  TRIAGED: 'Eingeordnet',
  IN_PROGRESS: 'In Bearbeitung',
  WAITING: 'Wartet auf Antwort',
  RESOLVED: 'Gelöst',
  CLOSED: 'Geschlossen',
};
export type TicketStatus = (typeof ticketStatuses)[number];
export type TicketPriority = (typeof ticketPriorities)[number];
export const ticketPriorityLabels: Record<TicketPriority, string> = {
  LOW: 'Niedrig',
  NORMAL: 'Normal',
  HIGH: 'Hoch',
  URGENT: 'Dringend',
};
export const ticketCategories = ['QUESTION', 'BUG', 'ACCOUNT', 'OTHER'] as const;
/** Labels for support categories and the report kinds stored in the same column. */
export const ticketCategoryLabels: Record<string, string> = {
  QUESTION: 'Frage zur App',
  BUG: 'Fehler',
  ACCOUNT: 'Konto',
  OTHER: 'Sonstiges',
  USER: 'Profil',
  COMMUNITY_POST: 'Community-Beitrag',
  COMMUNITY_COMMENT: 'Community-Kommentar',
  REVIEW: 'Rezension',
  REVIEW_COMMENT: 'Rezensionskommentar',
  PERSON_REVIEW: 'Personen-Rezension',
  IDEA: 'Idee',
  IDEA_COMMENT: 'Ideenkommentar',
  BOOK_PROPOSAL: 'Buchvorschlag',
};
export const openTicketStatuses: readonly TicketStatus[] = [
  'OPEN',
  'TRIAGED',
  'IN_PROGRESS',
  'WAITING',
];
export const reportKinds = [
  'USER',
  'COMMUNITY_POST',
  'COMMUNITY_COMMENT',
  'REVIEW',
  'REVIEW_COMMENT',
  'PERSON_REVIEW',
  'IDEA',
  'IDEA_COMMENT',
] as const;
export type ReportKind = (typeof reportKinds)[number];
/** What a ticket points to: reported content, or a book proposal waiting for review. */
export type TicketTargetKind = ReportKind | 'BOOK_PROPOSAL';

/** Report reasons offered everywhere something can be reported. */
export const reportReasons = [
  'SPAM',
  'HARASSMENT',
  'HATE',
  'SPOILER',
  'INAPPROPRIATE',
  'IMPERSONATION',
  'OTHER',
] as const;
export type ReportReason = (typeof reportReasons)[number];
/**
 * German labels, stored at the start of the report text. The moderation queue then reads
 * the same regardless of the reporter's interface language.
 */
export const reportReasonLabels: Record<ReportReason, string> = {
  SPAM: 'Spam oder Werbung',
  HARASSMENT: 'Belästigung oder Beleidigung',
  HATE: 'Hass oder Diskriminierung',
  SPOILER: 'Unmarkierter Spoiler',
  INAPPROPRIATE: 'Unangemessene oder anstößige Inhalte',
  IMPERSONATION: 'Fake-Profil oder Identitätsmissbrauch',
  OTHER: 'Etwas anderes',
};
export type ReportTarget = 'content' | 'profile' | 'idea';
export const reportReasonsFor: Record<ReportTarget, readonly ReportReason[]> = {
  content: ['SPAM', 'HARASSMENT', 'HATE', 'SPOILER', 'INAPPROPRIATE', 'OTHER'],
  profile: ['SPAM', 'HARASSMENT', 'HATE', 'INAPPROPRIATE', 'IMPERSONATION', 'OTHER'],
  idea: ['SPAM', 'HARASSMENT', 'HATE', 'INAPPROPRIATE', 'OTHER'],
};
/** Details are optional except for "Etwas anderes", where they are the whole point. */
export const reportDetailsMin = (reason: ReportReason) => (reason === 'OTHER' ? 5 : 0);
/** Builds the stored report text; `max` is the target endpoint's length limit. */
export function composeReportReason(reason: ReportReason, details: string, max: number) {
  const label = reportReasonLabels[reason];
  const text = details.trim().replace(/\s+/g, ' ');
  return (text ? label + ': ' + text : label).slice(0, max);
}
/** Splits a stored report text back into its reason label and the reporter's details. */
export function splitReportReason(text: string): { label: string | null; details: string } {
  for (const label of Object.values(reportReasonLabels)) {
    if (text === label) return { label, details: '' };
    if (text.startsWith(label + ': ')) return { label, details: text.slice(label.length + 2) };
  }
  return { label: null, details: text };
}
export const supportTicketInput = z
  .object({
    title: z.string().trim().min(4).max(160),
    body: z.string().trim().min(10).max(10000),
    category: z.enum(['ACCOUNT', 'BUG', 'QUESTION', 'OTHER']).default('QUESTION'),
    notifyOnReply: z.boolean().default(false),
  })
  .strict();
export const supportReportInput = z
  .object({
    kind: z.enum(reportKinds),
    targetId: z.uuid(),
    reason: z.string().trim().min(5).max(1000),
  })
  .strict();
export const ticketUpdateInput = z
  .object({
    status: z.enum(ticketStatuses).optional(),
    priority: z.enum(ticketPriorities).optional(),
    assigneeId: z.uuid().nullable().optional(),
    version: z.number().int().min(0),
  })
  .strict();
export const supportMessageInput = z
  .object({ body: z.string().trim().min(1).max(10000), internal: z.boolean().default(false) })
  .strict();
export const supportReplyMailInput = z.object({ enabled: z.boolean() }).strict();
export const ideaInput = z
  .object({
    title: z.string().trim().min(4).max(160),
    body: z.string().trim().min(10).max(10000),
    anonymous: z.boolean().default(false),
  })
  .strict();
export const ideaUpdateInput = z
  .object({
    status: z.enum(ideaStatuses),
    response: z.string().trim().max(3000),
    version: z.number().int().min(0),
  })
  .strict();
export const ideaCommentInput = z.object({ body: z.string().trim().min(1).max(3000) }).strict();
export const ideaVoteInput = z
  .object({ value: z.union([z.literal(-1), z.literal(0), z.literal(1)]) })
  .strict();
export const staffHandleInput = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_]{2,23}$/);
const staffRoleList = z
  .array(z.enum(staffRoles))
  .max(6)
  .refine((roles) => new Set(roles).size === roles.length);
export const staffMemberInput = z
  .object({
    userId: z.uuid(),
    previousRoles: staffRoleList,
    roles: staffRoleList,
  })
  .strict();
export const faqInput = z
  .object({
    question: z.string().trim().min(4).max(200),
    answer: z.string().trim().min(4).max(10000),
    category: z.string().trim().min(2).max(60),
    position: z.number().int().min(0).max(10000),
    published: z.boolean(),
  })
  .strict();
export const roadmapItemInput = z
  .object({
    title: z.string().trim().min(4).max(160),
    body: z.string().trim().min(4).max(5000),
    status: z.enum(ideaStatuses),
    position: z.number().int().min(0).max(10000),
    published: z.boolean(),
    ideaId: z.uuid().nullable().default(null),
  })
  .strict();
export const sanctionKinds = ['MUTE', 'SUSPEND'] as const;
export type SanctionKind = (typeof sanctionKinds)[number];
export const sanctionKindLabels: Record<SanctionKind, string> = {
  MUTE: 'Timeout',
  SUSPEND: 'Kontosperre',
};
/** Offered durations in hours; null means until lifted. */
export const sanctionDurations: { hours: number | null; label: string }[] = [
  { hours: 1, label: '1 Stunde' },
  { hours: 24, label: '24 Stunden' },
  { hours: 72, label: '3 Tage' },
  { hours: 168, label: '7 Tage' },
  { hours: 720, label: '30 Tage' },
  { hours: null, label: 'Bis zur Aufhebung' },
];
export const sanctionInput = z
  .object({
    kind: z.enum(sanctionKinds),
    hours: z
      .number()
      .int()
      .min(1)
      .max(24 * 365)
      .nullable(),
    reason: z.string().trim().min(5).max(500),
    note: z.string().trim().max(1000).default(''),
  })
  .strict();
export const reportResolutionInput = z
  .object({
    action: z.enum(['remove', 'dismiss', 'sanction']),
    note: z.string().trim().min(5).max(1000),
    /** Profile reports: remove bio, avatar and banner and reset the display name. */
    resetProfile: z.boolean().default(false),
    /** Measure against the reported account or the author of the reported content. */
    sanction: sanctionInput.omit({ note: true }).nullable().default(null),
  })
  .strict();
export const manualSanctionInput = sanctionInput.extend({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{2,23}$/),
});
export interface UserSanction {
  id: string;
  kind: SanctionKind;
  reason: string;
  note: string;
  createdAt: string;
  endsAt: string | null;
  liftedAt: string | null;
  active: boolean;
  user: SupportPerson | null;
  createdBy: SupportPerson | null;
  liftedBy: SupportPerson | null;
  ticketId: string | null;
  canLift: boolean;
}
/** The signed-in person's own active restriction, shown as a notice in the apps. */
export interface OwnRestriction {
  kind: SanctionKind;
  reason: string;
  endsAt: string | null;
}
export const supportPageInput = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  q: z.string().trim().max(160).default(''),
  status: z.union([z.enum(ticketStatuses), z.literal('ACTIVE')]).optional(),
  priority: z.enum(ticketPriorities).optional(),
  kind: z.enum(['SUPPORT', 'REPORT']).optional(),
  mine: z.enum(['assigned', 'watching', 'unassigned']).optional(),
});
export const ideaPageInput = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  q: z.string().trim().max(160).default(''),
  status: z.enum(ideaStatuses).optional(),
  sort: z.enum(['top', 'new', 'discussed']).default('top'),
  mine: z.enum(['1']).optional(),
});
export const staffAreas = [
  'overview',
  'tickets',
  'reports',
  'sanctions',
  'ideas',
  'roadmap',
  'faq',
  'team',
  'audit',
] as const;
export type StaffArea = (typeof staffAreas)[number];
export const staffAreaLabels: Record<StaffArea, string> = {
  overview: 'Übersicht',
  tickets: 'Tickets',
  reports: 'Meldungen',
  sanctions: 'Sperren',
  ideas: 'Ideen',
  roadmap: 'Roadmap',
  faq: 'FAQ',
  team: 'Team & Rollen',
  audit: 'Audit-Protokoll',
};
/** Heartbeat of an open staff panel; entries expire shortly after the last one. */
export const staffPresenceInput = z
  .object({
    area: z.enum(staffAreas),
    ticketId: z.uuid().nullable().default(null),
    ideaId: z.uuid().nullable().default(null),
    typing: z.boolean().default(false),
    idle: z.boolean().default(false),
  })
  .strict();
export interface StaffPresence {
  userId: string;
  username: string;
  displayName: string;
  area: StaffArea;
  ticketId: string | null;
  ideaId: string | null;
  typing: boolean;
  idle: boolean;
  /** ISO time of the last heartbeat. */
  at: string;
}
export const ticketWatcherInput = z.object({ watching: z.boolean() }).strict();

export interface StaffIdentity {
  userId: string;
  owner: boolean;
  roles: StaffRole[];
  permissions: StaffPermission[];
}
export interface StaffMember {
  id: string;
  username: string;
  displayName: string;
  roles: StaffRole[];
  realmRoles: StaffRole[];
  owner: boolean;
}
export interface SupportPerson {
  id: string;
  username: string;
  displayName: string;
}
export interface SupportTicket {
  id: string;
  number: number;
  kind: 'SUPPORT' | 'REPORT';
  category: string;
  title: string;
  status: (typeof ticketStatuses)[number];
  priority: (typeof ticketPriorities)[number];
  version: number;
  createdAt: string;
  updatedAt: string;
  requester: SupportPerson | null;
  assignee: SupportPerson | null;
  watching: boolean;
  watcherCount: number;
}
export interface SupportTicketDetail extends SupportTicket {
  messagePage: number;
  messagesHasMore: boolean;
  body: string;
  notifyOnReply: boolean | null;
  targetKind: TicketTargetKind | null;
  targetId: string | null;
  /** `images`: pictures the content brings along (uploads of a book proposal), app paths. */
  target: { text: string; href: string; images?: string[] } | null;
  messages: {
    id: string;
    body: string;
    internal: boolean;
    author: SupportPerson | null;
    createdAt: string;
  }[];
  history: { id: string; action: string; actor: SupportPerson | null; createdAt: string }[];
  /** Staff only; empty for requesters. */
  watchers: SupportPerson[];
  /** Staff only: account behind the report (reported profile or content author). */
  subject: (SupportPerson & { sanctions: UserSanction[] }) | null;
  /** Staff only: other reports about the same content. */
  related: {
    id: string;
    number: number;
    body: string;
    status: TicketStatus;
    createdAt: string;
    requester: SupportPerson | null;
  }[];
}
export interface Idea {
  id: string;
  title: string;
  body: string;
  anonymous: boolean;
  author: SupportPerson | null;
  status: IdeaStatus;
  response: string;
  score: number;
  upvotes: number;
  downvotes: number;
  myVote: number;
  version: number;
  createdAt: string;
  commentCount: number;
  isMine: boolean;
  /** Published roadmap entries linked to this idea (detail view only). */
  roadmap?: { id: string; title: string; status: IdeaStatus }[];
}
export interface IdeaPage extends SupportPage<Idea> {
  /** Visible ideas per status, independent of the current filter. */
  counts: Record<IdeaStatus, number>;
}
export interface StaffOverview {
  tickets: { open: number; unassigned: number; assigned: number; watching: number } | null;
  reports: { open: number; unassigned: number } | null;
  ideas: { review: number; total: number } | null;
  roadmap: { published: number; drafts: number } | null;
  faqs: { published: number; drafts: number } | null;
  team: number | null;
  assigned: SupportTicket[];
}
export interface StaffAuditEntry {
  id: string;
  action: string;
  target: string;
  detail: unknown;
  actor: SupportPerson | null;
  createdAt: string;
}
export interface IdeaComment {
  id: string;
  body: string;
  author: SupportPerson | null;
  createdAt: string;
  canDelete: boolean;
}
export interface Faq {
  id: string;
  question: string;
  answer: string;
  category: string;
  position: number;
  published: boolean;
}
export interface RoadmapItem {
  id: string;
  title: string;
  body: string;
  status: IdeaStatus;
  position: number;
  published: boolean;
  ideaId: string | null;
}
export interface SupportPage<T> {
  items: T[];
  page: number;
  hasMore: boolean;
}
export interface ProfileRecognition {
  roles: string[];
  contributions: { id: string; title: string; status: IdeaStatus }[];
  count: number;
}
export const APP_VERSION = '0.13.0';
