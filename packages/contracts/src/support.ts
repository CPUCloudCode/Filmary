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
  LIVE: 'Die Umsetzung ist in Taleshelf verfügbar.',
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
  SHELF_NOTE: 'Text im Shelf',
  IDEA: 'Idee',
  IDEA_COMMENT: 'Ideenkommentar',
  BOOK_PROPOSAL: 'Buchvorschlag',
  LIST_PROPOSAL: 'Listenvorschlag',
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
  'SHELF_NOTE',
  'IDEA',
  'IDEA_COMMENT',
] as const;
export type ReportKind = (typeof reportKinds)[number];
/** Proposals reviewed in Taleshelf; their tickets mirror the review. */
export const proposalTargetKinds = ['BOOK_PROPOSAL', 'LIST_PROPOSAL'] as const;
export type ProposalTargetKind = (typeof proposalTargetKinds)[number];
export const isProposalTarget = (kind: string | null): kind is ProposalTargetKind =>
  (proposalTargetKinds as readonly string[]).includes(kind ?? '');
/** What a ticket points to: reported content, or a proposal waiting for review. */
export type TicketTargetKind = ReportKind | ProposalTargetKind;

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
/** Files on support requests and replies: screenshots, PDFs and plain-text logs. */
export const supportAttachmentTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
] as const;
export type SupportAttachmentType = (typeof supportAttachmentTypes)[number];
export const SUPPORT_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const SUPPORT_ATTACHMENTS_PER_MESSAGE = 5;
/** All attachments of one ticket together (request and replies). */
export const SUPPORT_ATTACHMENTS_PER_TICKET = 30;
/** Unsent uploads per person; older than a day they expire. */
export const SUPPORT_PENDING_ATTACHMENTS = 10;
export const supportAttachmentQuery = z
  .object({ name: z.string().trim().min(1).max(255) })
  .strict();
export interface SupportAttachment {
  id: string;
  name: string;
  mime: SupportAttachmentType;
  size: number;
}
const attachmentIds = z
  .array(z.uuid())
  .max(SUPPORT_ATTACHMENTS_PER_MESSAGE)
  .refine((ids) => new Set(ids).size === ids.length, 'Jeder Anhang nur einmal.')
  .default([]);
export const supportTicketInput = z
  .object({
    title: z.string().trim().min(4).max(160),
    body: z.string().trim().min(10).max(10000),
    category: z.enum(['ACCOUNT', 'BUG', 'QUESTION', 'OTHER']).default('QUESTION'),
    notifyOnReply: z.boolean().default(false),
    attachmentIds,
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
  .object({
    body: z.string().trim().min(1).max(10000),
    internal: z.boolean().default(false),
    attachmentIds,
  })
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
/** Languages FAQ content can be translated into; German is always the source text. */
export const contentLocales = ['en', 'fr', 'es', 'it'] as const;
export type ContentLocale = (typeof contentLocales)[number];
export const contentLocaleLabels: Record<'de' | ContentLocale, string> = {
  de: 'Deutsch',
  en: 'English',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
};
const unique = (values: string[]) => new Set(values).size === values.length;
export const faqTranslationInput = z
  .object({
    locale: z.enum(contentLocales),
    question: z.string().trim().min(4).max(200),
    answer: z.string().trim().min(4).max(10000),
    /** Confirms an unchanged translation as matching the current German text. */
    current: z.boolean().optional(),
  })
  .strict();
export const faqInput = z
  .object({
    question: z.string().trim().min(4).max(200),
    answer: z.string().trim().min(4).max(10000),
    categoryId: z.uuid(),
    /** Omitted: new questions go to the end, edits keep their place. */
    position: z.number().int().min(0).max(10000).optional(),
    published: z.boolean(),
    /** Omitted: translations stay as they are. Given: the complete set (missing ones are removed). */
    translations: z
      .array(faqTranslationInput)
      .max(contentLocales.length)
      .refine((list) => unique(list.map((t) => t.locale)))
      .optional(),
  })
  .strict();
const categoryName = z.string().trim().min(2).max(60);
export const faqCategoryInput = z
  .object({
    name: categoryName,
    translations: z
      .object({
        en: categoryName.optional(),
        fr: categoryName.optional(),
        es: categoryName.optional(),
        it: categoryName.optional(),
      })
      .strict()
      .default({}),
  })
  .strict();
/** Complete FAQ order after dragging, top to bottom, and optionally the category order. */
export const faqOrderInput = z
  .object({
    ids: z.array(z.uuid()).min(1).max(500).refine(unique),
    categories: z.array(z.uuid()).max(100).refine(unique).optional(),
  })
  .strict();
export const publicFaqQuery = z.object({ locale: z.enum(['de', ...contentLocales]).optional() });

/** Editorial content whose deletion goes through approval when someone else created it. */
export const deletionKinds = ['FAQ', 'FAQ_CATEGORY', 'ROADMAP'] as const;
export type DeletionKind = (typeof deletionKinds)[number];
export const deletionStatuses = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type DeletionStatus = (typeof deletionStatuses)[number];
export const deletionInput = z
  .object({
    kind: z.enum(deletionKinds),
    targetId: z.uuid(),
    reason: z.string().trim().max(500).default(''),
  })
  .strict();
export const deletionVoteInput = z.object({ approve: z.boolean() }).strict();
/**
 * Outcome of a deletion request. Approved by one admin, by the person who created the entry
 * (they could delete it themselves) or by two other team members. The requester's own vote
 * never counts; an admin's request is carried out right away instead of becoming a request.
 */
export function deletionOutcome(
  votes: readonly { userId: string; approve: boolean; admin: boolean }[],
  people: { requesterId: string | null; creatorId: string | null },
): 'APPROVED' | 'REJECTED' | null {
  const counted = votes.filter((v) => v.userId !== people.requesterId);
  const decisive = (v: (typeof counted)[number]) => v.admin || v.userId === people.creatorId;
  const yes = counted.filter((v) => v.approve);
  const no = counted.filter((v) => !v.approve);
  if (yes.some(decisive) || yes.length >= 2) return 'APPROVED';
  if (no.some(decisive) || no.length >= 2) return 'REJECTED';
  return null;
}
export const roadmapItemInput = z
  .object({
    title: z.string().trim().min(4).max(160),
    body: z.string().trim().min(4).max(5000),
    status: z.enum(ideaStatuses),
    position: z.number().int().min(0).max(10000).optional(),
    published: z.boolean(),
    ideaId: z.uuid().nullable().default(null),
  })
  .strict();
/** Roadmap board after dragging: every entry with its column, in display order. */
export const roadmapOrderInput = z
  .object({
    items: z
      .array(z.object({ id: z.uuid(), status: z.enum(ideaStatuses) }).strict())
      .min(1)
      .max(500)
      .refine((items) => new Set(items.map((i) => i.id)).size === items.length),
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
  /** Ideas still in review with enough support to be discussed for the roadmap. */
  candidates: z.enum(['1']).optional(),
});
/** Score from which an idea in review counts as a roadmap candidate. */
export const IDEA_CANDIDATE_SCORE = 5;
export const ticketBoardInput = z.object({
  kind: z.enum(['SUPPORT', 'REPORT']).default('SUPPORT'),
  scope: z.enum(['mine', 'all']).default('mine'),
  priority: z.enum(ticketPriorities).optional(),
});
export interface TicketBoard {
  columns: { status: TicketStatus; total: number; items: SupportTicket[] }[];
  /** Tickets whose status follows a book proposal under review; they cannot be moved. */
  locked: string[];
}
export const auditPageInput = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  area: z.enum(['team', 'ticket', 'report', 'user', 'idea', 'faq', 'roadmap']).optional(),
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
  avatarUrl: string | null;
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
  avatarUrl: string | null;
  roles: StaffRole[];
  realmRoles: StaffRole[];
  owner: boolean;
}
export interface SupportPerson {
  id: string;
  username: string;
  displayName: string;
  /** Path on the Taleshelf app; null without a picture. */
  avatarUrl: string | null;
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
  targetKind: TicketTargetKind | null;
}
export interface SupportTicketDetail extends SupportTicket {
  messagePage: number;
  messagesHasMore: boolean;
  body: string;
  notifyOnReply: boolean | null;
  targetId: string | null;
  /** `images`: pictures the content brings along (uploads of a book proposal), app paths. */
  target: { text: string; href: string; images?: string[] } | null;
  /** Files sent with the request itself. */
  attachments: SupportAttachment[];
  messages: {
    id: string;
    body: string;
    internal: boolean;
    author: SupportPerson | null;
    createdAt: string;
    attachments: SupportAttachment[];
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
  /** Open verification requests; `waiting` ones still lack the applicant's e-mail code. */
  verifications: { open: number; waiting: number } | null;
  ideas: { review: number; total: number; candidates: number } | null;
  roadmap: { published: number; drafts: number } | null;
  faqs: { published: number; drafts: number } | null;
  /** Open deletion requests the viewer may decide on. */
  deletions: number | null;
  team: number | null;
  assigned: SupportTicket[];
}
/** What an audit entry is about, resolved to a readable name and a link where it still exists. */
export interface StaffAuditSubject {
  kind: 'ticket' | 'user' | 'idea' | 'faq' | 'roadmap';
  label: string;
  href: string | null;
}
/** Who acted, with the team roles they hold today. */
export interface StaffAuditActor extends SupportPerson {
  roles: StaffRole[];
  owner: boolean;
}
export interface StaffAuditEntry {
  id: string;
  action: string;
  target: string;
  detail: unknown;
  actor: StaffAuditActor | null;
  createdAt: string;
  subject: StaffAuditSubject | null;
  /** Ticket the action came from (measures from a report). */
  ticket: StaffAuditSubject | null;
  /** New assignee of a ticket update (null when the change did not touch it). */
  assignee: StaffAuditSubject | null;
}
export interface IdeaComment {
  id: string;
  body: string;
  author: SupportPerson | null;
  createdAt: string;
  canDelete: boolean;
}
export interface DeletionVote {
  person: SupportPerson | null;
  approve: boolean;
  admin: boolean;
  /** The vote comes from the person who created the entry. */
  creator: boolean;
  createdAt: string;
}
export interface DeletionRequest {
  id: string;
  kind: DeletionKind;
  targetId: string;
  label: string;
  reason: string;
  status: DeletionStatus;
  createdAt: string;
  decidedAt: string | null;
  requestedBy: SupportPerson | null;
  createdBy: SupportPerson | null;
  votes: DeletionVote[];
  myVote: boolean | null;
  canVote: boolean;
  canCancel: boolean;
}
/** Own entries and admins delete right away; everything else needs approval. */
export type DeleteMode = 'direct' | 'request';
export interface DeletionResult {
  deleted: boolean;
  request: DeletionRequest | null;
}
interface EditorialMeta {
  createdBy: SupportPerson | null;
  deleteMode: DeleteMode;
  pendingDeletion: DeletionRequest | null;
}
export interface FaqTranslation {
  locale: ContentLocale;
  question: string;
  answer: string;
  /** The German text changed after this translation was written. */
  outdated: boolean;
}
export interface FaqCategory extends EditorialMeta {
  id: string;
  name: string;
  translations: Partial<Record<ContentLocale, string>>;
  position: number;
  faqCount: number;
}
export interface Faq extends EditorialMeta {
  id: string;
  question: string;
  answer: string;
  categoryId: string;
  /** German category name. */
  category: string;
  position: number;
  published: boolean;
  translations: FaqTranslation[];
}
export interface StaffFaqs {
  categories: FaqCategory[];
  items: Faq[];
}
/** A published question in the requested language, German where no translation exists. */
export interface PublicFaq {
  id: string;
  question: string;
  answer: string;
  categoryId: string;
  category: string;
  locale: 'de' | ContentLocale;
}
export interface PublicFaqs {
  categories: { id: string; name: string }[];
  items: PublicFaq[];
}
export interface RoadmapItem {
  id: string;
  title: string;
  body: string;
  status: IdeaStatus;
  position: number;
  published: boolean;
  ideaId: string | null;
  /** Up minus down votes of the linked community idea; null without one. */
  ideaScore: number | null;
  /** Staff view only. */
  createdBy?: SupportPerson | null;
  deleteMode?: DeleteMode;
  pendingDeletion?: DeletionRequest | null;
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
export const APP_VERSION = '0.24.0';
